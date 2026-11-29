"""Offline checks for the curriculum loop, feedback, and skill snapshots."""

import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

import train
from test_inference import SKILLS, load_evolution_module


TASK = {"fov": 35, "fnum": 2.8, "effl": 50, "rms_target": 0.05}


class TrainingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.output = self.root / "training"

    def run_cli(self, *args):
        with mock.patch.dict(os.environ), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return train.main(list(args))

    def test_dry_run_prepares_empty_before_snapshot_without_services(self):
        with mock.patch.object(train, "load_backend") as backend:
            self.assertEqual(self.run_cli("--output", str(self.output), "--episodes", "2", "--dry-run"), 0)
            backend.assert_not_called()
        self.assertEqual(json.loads((self.output / "skills_before.json").read_text()), {})
        self.assertFalse((self.output / "skills_after.json").exists())
        self.assertEqual(json.loads((self.output / "training.json").read_text())["status"], "dry_run")

    def test_fixed_tasks_and_initial_snapshot_are_validated_before_output(self):
        tasks = self.root / "tasks.json"
        tasks.write_text(json.dumps([TASK]))
        skills = self.root / "skills.json"
        skills.write_text(json.dumps(SKILLS))
        self.run_cli("--output", str(self.output), "--tasks", str(tasks), "--initial-skills", str(skills), "--dry-run")
        self.assertEqual(json.loads((self.output / "skills_before.json").read_text()), SKILLS)
        self.assertEqual(len(json.loads((self.output / "planned_tasks.json").read_text())), 1)
        with self.assertRaises(SystemExit):
            self.run_cli("--output", str(self.root / "bad"), "--tasks", str(tasks), "--episodes", "2", "--dry-run")
        self.assertFalse((self.root / "bad").exists())
        self.assertEqual(json.loads(skills.read_text()), SKILLS)

    def fake_backend(self, *, fail=False):
        history, seen_counts = [], []
        context = {}
        agent = SimpleNamespace(_executor=object())
        def record(spec, passed):
            history.append((spec, passed))
        def propose():
            return {**TASK, "fov": 35 + len(history)}
        def design(query, directory, *, targets):
            self.assertIsNone(agent._executor)
            agent._executor = object()
            directory.mkdir(parents=True)
            if fail:
                raise RuntimeError("Optical service unavailable")
            learned = json.loads((self.output / "learned_skills.json").read_text())
            seen_counts.append(len(learned))
            learned[f"skill_{len(learned)}"] = next(iter(SKILLS.values()))
            train.save_json(self.output / "learned_skills.json", learned)
            return {"status": "verified", "passed": len(seen_counts) > 1}
        evolve = SimpleNamespace(_SESSION_CTX=context, propose_curriculum=mock.Mock(side_effect=propose), record_curriculum_result=record)
        return SimpleNamespace(agent=agent, evolve=evolve, design=design), history, seen_counts

    def test_curriculum_uses_feedback_and_next_episode_loads_new_skills(self):
        backend, history, seen = self.fake_backend()
        def load():
            self.assertEqual(os.environ["LENS_SKILLS_READ_ONLY"], "0")
            self.assertEqual(os.environ["LENS_REPRO_DATA_DIR"], str(self.output))
            return backend
        with mock.patch.object(train, "load_backend", side_effect=load):
            self.assertEqual(self.run_cli("--output", str(self.output), "--episodes", "2"), 0)
        self.assertEqual(seen, [0, 1])
        self.assertEqual([passed for _, passed in history], [False, True])
        self.assertEqual([spec["fov"] for spec, _ in history], [35, 36])
        self.assertEqual(json.loads((self.output / "skills_before.json").read_text()), {})
        self.assertEqual(len(json.loads((self.output / "skills_after.json").read_text())), 2)
        metadata = json.loads((self.output / "training.json").read_text())
        self.assertEqual(metadata["episodes_completed"], 2)
        self.assertEqual(metadata["status"], "completed")

    def test_history_is_not_duplicated_when_session_hook_already_recorded_it(self):
        backend, history, _ = self.fake_backend()
        original = backend.design
        def recorded(*args, **kwargs):
            result = original(*args, **kwargs)
            backend.evolve.record_curriculum_result(kwargs["targets"], result["passed"])
            backend.evolve._SESSION_CTX["_curriculum_recorded"] = True
            return result
        backend.design = recorded
        with mock.patch.object(train, "load_backend", return_value=backend):
            self.run_cli("--output", str(self.output), "--episodes", "2")
        self.assertEqual(len(history), 2)

    def test_design_error_saves_failure_feedback_and_final_snapshot(self):
        backend, history, _ = self.fake_backend(fail=True)
        with mock.patch.object(train, "load_backend", return_value=backend):
            self.assertEqual(self.run_cli("--output", str(self.output), "--episodes", "2"), 2)
        self.assertEqual(len(history), 1)
        self.assertFalse(history[0][1])
        metadata = json.loads((self.output / "training.json").read_text())
        self.assertEqual(metadata["status"], "failed")
        self.assertEqual(metadata["episodes_completed"], 1)
        self.assertTrue((self.output / "skills_after.json").exists())

    def test_rejects_invalid_generated_optical_targets(self):
        for patch in ({"fov": 180}, {"fov": 121}, {"fnum": 0}, {"effl": 1}, {"rms_target": float("nan")}, {"fov": True}):
            with self.assertRaises(ValueError):
                train.validate_task({**TASK, **patch}, generated=True)

    def test_interrupt_preserves_snapshot_and_marks_run_interrupted(self):
        with mock.patch.object(train, "load_backend", side_effect=KeyboardInterrupt):
            self.assertEqual(self.run_cli("--output", str(self.output)), 130)
        metadata = json.loads((self.output / "training.json").read_text())
        self.assertEqual(metadata["status"], "interrupted")
        self.assertEqual(json.loads((self.output / "skills_after.json").read_text()), {})

    def test_fixed_tasks_skip_curriculum_model(self):
        backend, history, _ = self.fake_backend()
        tasks = self.root / "tasks.json"
        tasks.write_text(json.dumps([TASK]))
        with mock.patch.object(train, "load_backend", return_value=backend):
            self.run_cli("--output", str(self.output), "--tasks", str(tasks))
        backend.evolve.propose_curriculum.assert_not_called()
        self.assertEqual(len(history), 1)


class CurriculumHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_filtered_session_still_records_verified_outcome(self):
        module = load_evolution_module(self.root, False)
        module._SESSION_CTX.update({"target_spec": TASK, "zemax_result": {"passed": False}})
        with mock.patch.object(module, "distill_session", return_value=None):
            report = module.end_session(True, {}, "unused", "https://unused.invalid/")
        history = json.loads((self.root / "curriculum_history.json").read_text())
        self.assertEqual(len(history["failed"]), 1)
        self.assertEqual(len(history["solved"]), 0)
        self.assertFalse(report["distilled"])
        self.assertTrue(module._SESSION_CTX["_curriculum_recorded"])


if __name__ == "__main__":
    unittest.main()
