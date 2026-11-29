"""Offline checks for explicit skill snapshots and inference-only mutation gates."""

import __future__
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

import inference


SKILLS = {"Skill L-0001: test": {
    "summary": "Optical test skill", "full": "A test optical strategy",
    "triggers": ["FOV"], "skill_code": "best_rms_achieved = 0.05\n",
}}


def load_evolution_module(root, read_only):
    # Replace only unavailable model/config imports; execute the actual module
    # and its load/write functions. Postponed annotations also allow these
    # offline tests to run on hosts older than the supported runtime Python.
    tools = types.ModuleType("langchain_core.tools")
    tools.tool = lambda function: function
    config = types.ModuleType("lensdesigner_config")
    config.DATA_DIR, config.EMB_MODEL = root, "unused-offline-model"
    config.GEMINI_BASE_URL, config.gateway_headers = "https://unused.invalid/", lambda _: {}
    module = types.ModuleType("self_evolve_offline_test")
    source = (inference.REPO / "self_evolve.py").read_text(encoding="utf-8")
    with mock.patch.dict(sys.modules, {"langchain_core.tools": tools, "lensdesigner_config": config}), mock.patch.dict(os.environ, {"LENS_SKILLS_READ_ONLY": "1" if read_only else "0"}):
        exec(compile(source, "self_evolve.py", "exec", flags=__future__.annotations.compiler_flag), module.__dict__)
    return module


class InferenceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "source.json"
        self.source.write_text(json.dumps(SKILLS), encoding="utf-8")

    def run_cli(self, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return inference.main(list(args))

    def test_empty_baseline_is_explicit_and_does_not_fall_back(self):
        output = self.root / "before"
        self.assertEqual(self.run_cli("--no-learned-skills", "--query", "FOV=35 F/2.8", "--output", str(output), "--dry-run"), 0)
        self.assertEqual(json.loads((output / "learned_skills.json").read_text()), {})
        metadata = json.loads((output / "inference.json").read_text())
        self.assertEqual(metadata["skill_count"], 0)
        self.assertEqual(metadata["skills_sha256"], hashlib.sha256((output / "learned_skills.json").read_bytes()).hexdigest())

    def test_bundled_examples_and_explicit_snapshot_load_separately(self):
        for mode, count in ((["--bundled-skills"], 2), (["--skills", str(self.source)], 1)):
            output = self.root / str(count)
            self.run_cli(*mode, "--query", "FOV=35 F/2.8", "--output", str(output), "--dry-run")
            self.assertEqual(len(json.loads((output / "learned_skills.json").read_text())), count)
        self.assertEqual(json.loads(self.source.read_text()), SKILLS)

    def test_missing_or_invalid_snapshot_fails_before_output_creation(self):
        for source in (self.root / "missing.json", self.source):
            if source == self.source:
                source.write_text('{"invalid": {"summary": "no full text"}}')
            with self.assertRaises(SystemExit) as error:
                self.run_cli("--skills", str(source), "--query", "FOV=35", "--output", str(self.root / "output"), "--dry-run")
            self.assertEqual(error.exception.code, 2)
            self.assertFalse((self.root / "output").exists())

    def test_existing_output_is_not_overwritten(self):
        output = self.root / "output"
        output.mkdir()
        marker = output / "learned_skills.json"
        marker.write_text("keep this")
        with self.assertRaises(SystemExit):
            self.run_cli("--no-learned-skills", "--query", "FOV=35", "--output", str(output), "--dry-run")
        self.assertEqual(marker.read_text(), "keep this")

    def test_real_launch_sets_read_only_and_records_child_status(self):
        output = self.root / "run"
        source_bytes = self.source.read_bytes()
        def child(command, *, cwd, env):
            self.assertEqual(env["LENS_SKILLS_READ_ONLY"], "1")
            self.assertEqual(env["LENS_REPRO_DATA_DIR"], str(output.resolve()))
            self.assertEqual(cwd, inference.REPO)
            self.assertIn("design", command)
            return subprocess.CompletedProcess(command, 2)
        with mock.patch.object(inference.subprocess, "run", side_effect=child):
            self.assertEqual(self.run_cli("--skills", str(self.source), "--query", "FOV=35 F/2.8", "--output", str(output)), 2)
        metadata = json.loads((output / "inference.json").read_text())
        self.assertTrue(metadata["skills_unchanged"])
        self.assertEqual(metadata["exit_code"], 2)
        self.assertEqual(self.source.read_bytes(), source_bytes)

    def test_unexpected_snapshot_change_is_reported_as_failure(self):
        output = self.root / "changed"
        def child(command, *, cwd, env):
            (Path(env["LENS_REPRO_DATA_DIR"]) / "learned_skills.json").write_text("{}")
            return subprocess.CompletedProcess(command, 0)
        with mock.patch.object(inference.subprocess, "run", side_effect=child):
            self.assertEqual(self.run_cli("--skills", str(self.source), "--query", "FOV=35", "--output", str(output)), 2)
        self.assertFalse(json.loads((output / "inference.json").read_text())["skills_unchanged"])

    def test_batch_command_and_invalid_limit(self):
        tasks = self.root / "tasks.json"
        tasks.write_text('[{"id": "test", "query": "FOV=35 F/2.8"}]')
        output = self.root / "batch"
        self.run_cli("--no-learned-skills", "--testset", str(tasks), "--limit", "1", "--output", str(output), "--dry-run")
        command = json.loads((output / "inference.json").read_text())["command"]
        self.assertIn("benchmark", command)
        self.assertEqual(command[-2:], ["--limit", "1"])
        with self.assertRaises(SystemExit):
            self.run_cli("--no-learned-skills", "--query", "FOV=35", "--limit", "1", "--output", str(self.root / "bad"))


class SkillMutationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def load_module(self, read_only):
        return load_evolution_module(self.root, read_only)

    def test_read_only_disables_append_update_and_distillation(self):
        module = self.load_module(True)
        path = self.root / "learned_skills.json"
        path.write_text(json.dumps(SKILLS))
        before = path.read_bytes()
        module._TRAJECTORY.append({"tool": "test"})
        with mock.patch.object(module, "distill_session") as distill:
            self.assertFalse(module.append_skill(SKILLS[next(iter(SKILLS))])[0])
            self.assertFalse(module.update_skill_best_rms(next(iter(SKILLS)), 0.02)[0])
            report = module.end_session(True, {}, "unused", "https://unused.invalid/")
            distill.assert_not_called()
        self.assertFalse(report["distilled"])
        self.assertFalse(report["appended"])
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(module._TRAJECTORY, [])

    def test_training_updates_are_preserved_when_not_read_only(self):
        module = self.load_module(False)
        path = self.root / "learned_skills.json"
        path.write_text(json.dumps(SKILLS))
        self.assertTrue(module.update_skill_best_rms(next(iter(SKILLS)), 0.02)[0])
        self.assertIn("0.020000", json.loads(path.read_text())[next(iter(SKILLS))]["skill_code"])

    def test_empty_json_overrides_bundled_fallback(self):
        module = self.load_module(True)
        self.assertEqual(len(module._load_learned()), 2)
        (self.root / "learned_skills.json").write_text("{}")
        self.assertEqual(module._load_learned(), {})


if __name__ == "__main__":
    unittest.main()
