#!/usr/bin/env python3
"""Run LensDesigner inference with an isolated, frozen learned-skill snapshot."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys

REPO = Path(__file__).resolve().parent


def validate_skills(skills):
    if not isinstance(skills, dict):
        raise ValueError("Skills must be a JSON object mapping skill names to records")
    for name, record in skills.items():
        if not isinstance(name, str) or not name.strip() or not isinstance(record, dict):
            raise ValueError("Each skill needs a nonempty name and an object record")
        for field in ("summary", "full"):
            if not isinstance(record.get(field), str) or not record[field].strip():
                raise ValueError(f"Skill {name!r} needs a nonempty {field!r} string")
        if not isinstance(record.get("skill_code", ""), str):
            raise ValueError(f"Skill {name!r}: skill_code must be a string")
        triggers = record.get("triggers", [])
        if not isinstance(triggers, list) or not all(isinstance(t, str) for t in triggers):
            raise ValueError(f"Skill {name!r}: triggers must be an array of strings")
    return skills


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sources = parser.add_mutually_exclusive_group(required=True)
    sources.add_argument("--skills", type=Path, help="Explicit learned_skills.json snapshot")
    sources.add_argument("--no-learned-skills", action="store_true", help="Empty learned-skill baseline; built-in optical skills remain enabled")
    sources.add_argument("--bundled-skills", action="store_true", help="Use the two examples in learned_skills.py, not a paper checkpoint")
    tasks = parser.add_mutually_exclusive_group(required=True)
    tasks.add_argument("--query", help="Single design query, e.g. 'FOV=35 F/2.8 RMS<0.05'")
    tasks.add_argument("--testset", type=Path, help="JSON task array for batch inference")
    parser.add_argument("--limit", type=int, help="Limit batch inference to this many tasks")
    parser.add_argument("--output", type=Path, required=True, help="New directory for snapshot, metadata, and results")
    parser.add_argument("--dry-run", action="store_true", help="Prepare the snapshot and print the command without calling models or Zemax")
    args = parser.parse_args(argv)
    if args.limit is not None and (args.testset is None or args.limit < 1):
        parser.error("--limit requires --testset and must be positive")

    try:
        if args.skills:
            source = str(args.skills.expanduser().resolve())
            skills = json.loads(Path(source).read_text(encoding="utf-8"))
        elif args.bundled_skills:
            from learned_skills import LEARNED_SKILLS
            source = "bundled examples (learned_skills.py); not a paper checkpoint"
            skills = LEARNED_SKILLS
        else:
            source, skills = "empty learned-skill baseline", {}
        validate_skills(skills)
        testset = args.testset.expanduser().resolve() if args.testset else None
        if testset:
            cases = json.loads(testset.read_text(encoding="utf-8"))
            if not isinstance(cases, list) or not cases:
                raise ValueError("Testset must be a nonempty JSON array")
            for case in cases:
                if not isinstance(case, dict) or "id" not in case or not isinstance(case.get("query"), str):
                    raise ValueError("Every test task must include id and a string query")
        snapshot = (json.dumps(skills, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")
        output = args.output.expanduser().resolve()
        output.mkdir(parents=True, exist_ok=False)
        (output / "learned_skills.json").write_bytes(snapshot)
        digest = hashlib.sha256(snapshot).hexdigest()
        command = [sys.executable, str(REPO / "eval.py")]
        if testset:
            command += ["benchmark", "--testset", str(testset), "--output", str(output / "results.jsonl")]
            if args.limit is not None:
                command += ["--limit", str(args.limit)]
        else:
            command += ["design", "--query", args.query, "--output", str(output / "result.json")]
        metadata = {
            "skills_source": source, "skill_count": len(skills), "skills_sha256": digest,
            "skills_read_only": True, "query": args.query,
            "testset": str(testset) if testset else None, "limit": args.limit,
            "dry_run": args.dry_run, "command": command,
        }
        (output / "inference.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (OSError, ValueError, TypeError) as error:
        parser.error(str(error))

    print(f"Frozen learned skills: {len(skills)}; SHA-256: {digest}", flush=True)
    print("Command:", shlex.join(command), flush=True)
    if args.dry_run:
        print("Dry run: snapshot prepared; no models or OpticStudio called.")
        return 0
    env = {**os.environ, "LENS_REPRO_DATA_DIR": str(output), "LENS_SKILLS_READ_ONLY": "1"}
    completed = subprocess.run(command, cwd=REPO, env=env)
    metadata["exit_code"] = completed.returncode
    metadata["skills_unchanged"] = hashlib.sha256((output / "learned_skills.json").read_bytes()).hexdigest() == digest
    (output / "inference.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if not metadata["skills_unchanged"]:
        print("Error: frozen skill snapshot changed during inference", file=sys.stderr)
        return 2
    return completed.returncode


if __name__ == "__main__":
    raise SystemExit(main())
