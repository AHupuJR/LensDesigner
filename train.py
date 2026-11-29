#!/usr/bin/env python3
"""Run curriculum-guided optical design and accumulate reusable learned skills."""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys
from types import SimpleNamespace

from inference import validate_skills

REPO = Path(__file__).resolve().parent
TARGETS = ("fov", "fnum", "effl", "rms_target")


def validate_task(task, *, generated=False):
    if not isinstance(task, dict):
        raise ValueError("A curriculum task must be an object with fov, fnum, effl, and rms_target")
    result = {}
    for key in TARGETS:
        value = task.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
            raise ValueError(f"Task {key} must be a finite positive number")
        result[key] = float(value)
    if result["fov"] >= 180:
        raise ValueError("Task FOV must be a full field angle below 180 degrees")
    if generated and (result["fov"] > 120 or result["fnum"] * result["effl"] < 20):
        raise ValueError("Generated task violates curriculum bounds: FOV <= 120 and F-number * EFFL >= 20")
    if "rationale" in task:
        if not isinstance(task["rationale"], str):
            raise ValueError("Task rationale must be a string")
        result["rationale"] = task["rationale"]
    return result


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def snapshot(path):
    raw = path.read_bytes()
    skills = validate_skills(json.loads(raw.decode("utf-8")))
    return {"skill_count": len(skills), "sha256": hashlib.sha256(raw).hexdigest()}


def load_backend():
    # Environment isolation must happen before these modules are imported.
    from dotenv import load_dotenv
    load_dotenv(REPO / ".env")
    if not os.environ.get("GEMINI_API_KEY"):
        raise ValueError("GEMINI_API_KEY is required for curriculum generation and skill distillation")
    import lensdesigner_config as config
    if not config.LIBRARY.is_file():
        raise ValueError("Set LENS_LIBRARY to an existing trusted LensLib lenses.pkl")
    import eval as evaluation
    evaluation.bridge_ready()
    import agent_zemax as agent
    import self_evolve as evolve
    if not agent._HAS_SELF_EVOLVE or evolve.SKILLS_READ_ONLY:
        raise ValueError("Self-evolution must be available and writable for training")
    return SimpleNamespace(agent=agent, evolve=evolve, design=evaluation.design)


def run_episodes(output, episodes, tasks, backend):
    completed = 0
    with (output / "progress.jsonl").open("x", encoding="utf-8") as progress:
        for index in range(episodes):
            proposed = tasks[index] if tasks is not None else backend.evolve.propose_curriculum()
            task = validate_task(proposed, generated=tasks is None)
            targets = {key: task[key] for key in TARGETS}
            query = (f"FOV={task['fov']:g} F/{task['fnum']:g} "
                     f"EFFL={task['effl']:g} RMS<{task['rms_target']:g}")
            directory = output / "episodes" / f"{index + 1:04d}"
            directory.mkdir(parents=True)
            save_json(directory / "task.json", {"query": query, **task})
            before = snapshot(output / "learned_skills.json")
            # Rebuild the planner prompt so each new episode sees updated skills.
            backend.agent._executor = None
            backend.evolve._SESSION_CTX.pop("_curriculum_recorded", None)
            backend.evolve._SESSION_CTX.pop("zemax_result", None)
            backend.evolve._SESSION_CTX.pop("evolution_report", None)
            error = None
            try:
                result = backend.design(query, directory / "session", targets=targets)
            except Exception as exc:
                error = f"{type(exc).__name__}: {exc}"
                result = {"query": query, "status": "error", "passed": False, "error": error}
            # end_session normally records feedback, even when no skill is added.
            # Also record attempts that failed before reaching that hook.
            if not backend.evolve._SESSION_CTX.get("_curriculum_recorded"):
                passed = result.get("status") == "verified" and result.get("passed") is True
                backend.evolve.record_curriculum_result(targets, passed)
                backend.evolve._SESSION_CTX["_curriculum_recorded"] = True
            after = snapshot(output / "learned_skills.json")
            row = {"episode": index + 1, "task": task, "query": query,
                   "before": before, "after": after, "result": result,
                   "evolution": backend.evolve._SESSION_CTX.get("evolution_report")}
            save_json(directory / "result.json", row)
            progress.write(json.dumps(row, ensure_ascii=False, allow_nan=False) + "\n")
            progress.flush()
            completed += 1
            print(f"Episode {completed}/{episodes}: {result.get('status')}; "
                  f"passed={result.get('passed')}; learned skills={after['skill_count']}", flush=True)
            if error:
                raise RuntimeError(error)
    return completed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path, help="New run directory")
    parser.add_argument("--episodes", type=int, help="Number of tasks (default: 10 generated tasks, or all fixed tasks)")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--initial-skills", type=Path, help="Continue from a saved JSON skill library; default: empty learned skills")
    source.add_argument("--bundled-skills", action="store_true", help="Start from the two illustrative bundled skills")
    parser.add_argument("--tasks", type=Path, help="Optional JSON array of numeric tasks instead of automatic curriculum generation")
    parser.add_argument("--dry-run", action="store_true", help="Prepare initial snapshots and plan without calling models or OpticStudio")
    args = parser.parse_args(argv)
    try:
        if args.episodes is not None and args.episodes < 1:
            raise ValueError("--episodes must be positive")
        if args.initial_skills:
            source_name = str(args.initial_skills.expanduser().resolve())
            skills = json.loads(Path(source_name).read_text(encoding="utf-8"))
        elif args.bundled_skills:
            from learned_skills import LEARNED_SKILLS
            source_name, skills = "bundled examples; not a paper checkpoint", LEARNED_SKILLS
        else:
            source_name, skills = "empty learned-skill baseline", {}
        validate_skills(skills)
        tasks = None
        if args.tasks:
            tasks = json.loads(args.tasks.expanduser().read_text(encoding="utf-8"))
            if not isinstance(tasks, list) or not tasks:
                raise ValueError("--tasks must contain a nonempty JSON array")
            tasks = [validate_task(task) for task in tasks]
        episodes = args.episodes if args.episodes is not None else (len(tasks) if tasks is not None else 10)
        if tasks is not None and episodes > len(tasks):
            raise ValueError("--episodes exceeds the number of fixed tasks")
        # Validate serialization before creating any run files.
        initial = json.dumps(skills, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        output = args.output.expanduser().resolve()
        output.mkdir(parents=True, exist_ok=False)
        (output / "skills_before.json").write_text(initial, encoding="utf-8")
        (output / "learned_skills.json").write_text(initial, encoding="utf-8")
    except (OSError, ValueError, TypeError) as error:
        parser.error(str(error))
    metadata = {"status": "dry_run" if args.dry_run else "running", "episodes_requested": episodes,
                "episodes_completed": 0, "curriculum": "fixed tasks" if tasks is not None else "model-generated",
                "initial_skills_source": source_name, "before": snapshot(output / "skills_before.json")}
    save_json(output / "training.json", metadata)
    if args.dry_run:
        if tasks is not None:
            save_json(output / "planned_tasks.json", tasks[:episodes])
        print(f"Prepared {episodes} {metadata['curriculum']} episodes in {output}. No model or OpticStudio calls made.")
        return 0
    # This process owns its run directory; do not reuse a frozen inference mode.
    os.environ["LENS_REPRO_DATA_DIR"] = str(output)
    os.environ["LENS_SKILLS_READ_ONLY"] = "0"
    exit_code = 0
    try:
        backend = load_backend()
        run_episodes(output, episodes, tasks, backend)
        metadata["status"] = "completed"
    except KeyboardInterrupt:
        metadata["status"] = "interrupted"
        print("Training interrupted; saving the current skill snapshot.", file=sys.stderr)
        exit_code = 130
    except Exception as error:
        metadata["status"], metadata["error"] = "failed", f"{type(error).__name__}: {error}"
        print(metadata["error"], file=sys.stderr)
        exit_code = 2
    finally:
        (output / "skills_after.json").write_bytes((output / "learned_skills.json").read_bytes())
        try:
            metadata["after"] = snapshot(output / "skills_after.json")
        except (ValueError, TypeError) as error:
            metadata["status"], metadata["snapshot_error"] = "failed", str(error)
            print(f"Invalid final skill snapshot: {error}", file=sys.stderr)
            exit_code = 2
        progress = output / "progress.jsonl"
        metadata["episodes_completed"] = len(progress.read_text(encoding="utf-8").splitlines()) if progress.exists() else 0
        save_json(output / "training.json", metadata)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
