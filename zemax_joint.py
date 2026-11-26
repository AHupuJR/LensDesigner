"""Drive prescription proposals with live optical measurements and DLS feedback."""

import copy
import json
import math
import os
from pathlib import Path

from argon_optics import _apply, _ask, _menu, _parse_proposals, measure
from zemax_campaign import _acceptance, _save
from zemax_protocol import verified_metrics


def _returned_surfaces(template, raw):
    returned = raw.get("surfaces_after")
    if not isinstance(returned, list) or len(returned) != len(template) - 1:
        raise ValueError("Zemax did not return the complete prescription")
    rows = copy.deepcopy(template)
    for row, updated in zip(rows[:-1], returned, strict=True):
        if row["surface_num"] != updated["surface_num"]:
            raise ValueError("Zemax returned a different surface order")
        row.update(updated)
    return rows


def _persist(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)


def _load_measure(request, lens, targets):
    reply = request("POST", "/load_lens", payload={
        "surfaces": lens["surfaces"], "fov": targets["fov"],
        "fnum": targets["fnum"], "stop_surface": lens.get("stop_surface"),
    }, timeout=50).json()
    if reply.get("ok") is not True:
        raise ValueError("Zemax did not load the supplied surface geometry")
    return verified_metrics(request("GET", "/metrics", timeout=25).json())


def _probes(lens, menu, tried, count=3):
    # Screen probe directions cheaply, then send only a diverse subset to Zemax.
    baseline = measure(lens)
    ranked = []
    for index in range(len(menu)):
        for step in (-.2, .2):
            if (index, step) in tried:
                continue
            candidate = _apply(lens, menu, {index: step})
            metric = measure(candidate)
            valid_slope = metric.get("valid") and baseline.get("valid")
            gain = metric["rms"] - baseline["rms"] if valid_slope else 0.0
            if valid_slope:
                gain += .1 * abs(metric["effl"] / baseline["effl"] - 1)
            ranked.append((not valid_slope, gain, index, step))
    used = set()
    for _, _, index, step in sorted(ranked):
        if index in used:
            continue
        tried.add((index, step))
        used.add(index)
        yield index, step
        if len(used) >= count:
            return


def _changes(lens, menu, edits):
    return [
        {"surface": lens["surfaces"][menu[i][0]]["surface_num"],
         "parameter": menu[i][1], "delta": menu[i][3] * step}
        for i, step in edits.items()
    ]


def propose(model, lens, targets, menu, row, prior, best):
    variables = [
        {"variable": i, "surface": lens["surfaces"][surface]["surface_num"],
         "parameter": field, "value": value, "max_change": span}
        for i, (surface, field, value, span) in enumerate(menu)
    ]
    state = {
        "fov": targets["fov"], "fnum": targets["fnum"],
        "baseline": row["reloaded_baseline"], "variables": variables,
        "zemax_measured_sensitivity": row["zemax_probes"],
        "prior_zemax_rounds": prior,
        "best_verified": best,
    }
    return _parse_proposals(_ask(model, state, evaluator="zemax"), len(menu))


def run_joint(request, prescription, output: Path, reference_report: Path, *, rounds, cycles):
    targets = {key: float(prescription["targets"][key]) for key in ("fov", "fnum", "effl")}
    if not all(math.isfinite(v) and v > 0 for v in targets.values()):
        raise ValueError("Invalid design targets")
    saved = json.loads(reference_report.read_text(encoding="utf-8"))
    if saved.get("lens_id") != prescription["lens_id"]:
        raise ValueError("Reference and input lens IDs differ")
    initial = saved.get("after") or saved.get("after_dls")
    if saved.get("status") != "verified" or not initial:
        raise ValueError("Reference has no verified Zemax endpoint")
    snapshot = (reference_report.parent / "after.zmx").read_bytes()
    if not snapshot:
        raise ValueError("Empty reference ZMX")
    lens = {**prescription, **targets,
            "surfaces": _returned_surfaces(prescription["surfaces"], saved["raw"] if "raw" in saved else saved["raw_dls"])}
    output.mkdir()
    (output / "best.zmx").write_bytes(snapshot)
    model = os.environ["LENS_LLM_MODEL"]
    report = {"lens_id": prescription["lens_id"], "model": model, "targets": targets,
              "reference": str(reference_report), "best": initial, "best_round": 0, "rounds": [],
              "cycles_per_round": cycles, "status": "running"}
    path = output / "report.json"
    _persist(path, report)

    tried = set()
    try:
        for number in range(1, rounds + 1):
            baseline = _load_measure(request, lens, targets)
            menu = _menu(lens)
            row = {"round": number, "reloaded_baseline": baseline, "zemax_probes": [], "proposals": []}
            report["rounds"].append(row)
            _persist(path, report)
            print(f"Round {number}: measuring Zemax surface sensitivities", flush=True)
            for index, step in _probes(lens, menu, tried):
                edits = {index: step}
                metrics = _load_measure(request, _apply(lens, menu, edits), targets)
                row["zemax_probes"].append({"variable": index, "step": step, "metrics": metrics})
                _persist(path, report)
            proposals = propose(model, lens, targets, menu, row, report["rounds"][:-1], report["best"])
            choices = []
            for edits, reason in proposals[:2]:
                candidate = _apply(lens, menu, edits)
                metrics = _load_measure(request, candidate, targets)
                item = {"edits": _changes(lens, menu, edits), "reason": reason, "metrics": metrics}
                row["proposals"].append(item)
                _persist(path, report)
                if abs(metrics["effl"] / targets["effl"] - 1) <= .02 and metrics["fnum"] <= baseline["fnum"] + .002:
                    choices.append((metrics["worst_rms_mm"], candidate, item))
            if not choices:
                row["status"] = "no_viable_model_proposal"
                _persist(path, report)
                continue
            _, candidate, pick = min(choices, key=lambda item: item[0])
            row["selected"] = pick
            pre_dls = pick["metrics"]
            if pick is not row["proposals"][-1]:
                pre_dls = _load_measure(request, candidate, targets)
            row["pre_dls"] = pre_dls

            def retain(metrics, stage, phase):
                checks = _acceptance(initial, report["best"], metrics, targets,
                                     field_slack=.10, min_gain_mm=.0001)
                if all(checks.values()):
                    pending = output / "best.tmp"
                    pending.write_bytes(stage.read_bytes())
                    pending.replace(output / "best.zmx")
                    report.update(best=metrics, best_round=number, best_phase=phase)
                    tried.clear()
                return checks

            seed_snapshot = output / f"round_{number:02d}_input.zmx"
            _save(request, seed_snapshot)
            row["pre_dls_checks"] = retain(pre_dls, seed_snapshot, "pre_dls")
            if all(row["pre_dls_checks"].values()):
                lens = candidate
            _persist(path, report)
            print(f"Round {number}: applying Argon edits and running {cycles} Zemax DLS cycles", flush=True)
            raw = request("POST", "/zemax_optimize", payload={
                "cycles": cycles, "target_effl": targets["effl"], "target_fnum": targets["fnum"],
            }, timeout=180).json()
            final = verified_metrics(raw)
            if raw.get("cycles_used") != cycles:
                raise ValueError("Zemax did not run the requested cycle count")
            row["dls"] = final
            row["warnings"] = raw.get("physics_warnings", [])
            stage = output / f"round_{number:02d}.zmx"
            _save(request, stage)
            checks = retain(final, stage, "post_dls")
            accepted = all(checks.values())
            row.update(checks=checks, accepted=accepted)
            if accepted:
                lens = {**candidate, "surfaces": _returned_surfaces(candidate["surfaces"], raw)}
            _persist(path, report)
            print(f"Round {number}: Zemax worst RMS {final['worst_rms_mm'] * 1000:.2f} um, "
                  f"{'accepted' if accepted else 'rejected'}", flush=True)
    except Exception as error:
        report.update(status="failed", error_type=type(error).__name__)
        _persist(path, report)
        raise
    report.update(status="completed")
    _persist(path, report)
    return report
