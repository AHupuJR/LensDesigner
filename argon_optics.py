"""Generate bounded prescription edits from optical sensitivity measurements."""

import copy
import json
import math
import os

from lensdesigner_config import gateway_headers
from local_optimizer import _variables
from optical_calculator import lens_to_surfaces, paraxial_trace, pupil_samples


PUPIL = pupil_samples(8)


def measure(lens):
    try:
        return paraxial_trace(lens_to_surfaces(lens), lens, pupil=PUPIL)
    except (ValueError, TypeError, FloatingPointError) as error:
        return {"valid": False, "msg": str(error)}


def _menu(lens):
    rows = lens_to_surfaces(lens)
    variables = _variables(lens, rows, radius_fraction=.025)
    first = 0 if lens.get("source") == "scratch" else 1
    end = len(rows) - (1 if first == 0 else 2)
    for index in range(first, end):
        row = rows[index]
        gap = float(row.get("thickness") or 0.0)
        if gap > .1 and str(row.get("material") or "AIR").strip().upper() == "AIR":
            variables.append((index, "thickness", gap, min(.3, .1 * gap)))
    return variables


def _apply(lens, menu, changes, scale=1.0):
    candidate = copy.deepcopy(lens)
    rows = lens_to_surfaces(candidate)
    for index, step in changes.items():
        row, parameter, value, span = menu[index]
        rows[row][parameter] = value + step * span * scale
    candidate["surfaces"] = rows
    return candidate


def _parse_proposals(content, count):
    text = content.strip()
    if text.startswith("```"):
        text = "\n".join(text.splitlines()[1:-1])
    payload = json.loads(text)
    entries = payload.get("candidates") if isinstance(payload, dict) else None
    if not isinstance(entries, list):
        raise ValueError("Planner returned an invalid candidate list")
    proposals = []
    for entry in entries[:4]:
        if not isinstance(entry, dict) or not isinstance(entry.get("edits"), list):
            continue
        edits = entry["edits"]
        if not 1 <= len(edits) <= 4:
            continue
        changes = {}
        for edit in edits:
            if not isinstance(edit, dict):
                break
            index, step = edit.get("variable"), edit.get("step")
            if (type(index) is not int or not 0 <= index < count or index in changes
                    or type(step) not in (int, float) or not math.isfinite(step)
                    or not 0 < abs(step) <= 1):
                break
            changes[index] = float(step)
        else:
            proposals.append((changes, str(entry.get("reason", ""))[:160]))
    return proposals


def _ask(model, state, *, evaluator="local"):
    from openai import OpenAI

    url = os.environ["LENS_LLM_BASE_URL"]
    client = OpenAI(base_url=url, api_key=os.environ["LENS_LLM_API_KEY"],
                    default_headers=gateway_headers(url), timeout=40, max_retries=0)
    limits = (
        "Preserve measured working F-number. Use the supplied Zemax probe and DLS feedback. "
        if evaluator == "zemax" else "Preserve all valid pupil fractions. "
    )
    response = client.chat.completions.create(
        model=model, temperature=0, max_tokens=4096,
        messages=[
            {"role": "system", "content": (
                "Design paired or single surface edits to reduce the worst-field spot RMS "
                "while preserving EFFL and limiting degradation in each field. "
                + limits + "Use the measured sensitivity for each side when available. "
                "Prefer steps that compensate one another's focal or field effects. "
                "Return JSON only: {\"candidates\":[{\"edits\":[{\"variable\":0,"
                "\"step\":-0.25}],\"reason\":\"short reason\"}]}. "
                "Return up to four candidates with one to four unique edits each. "
                "Steps are fractions of the provided bounds in the interval [-1,1]."
            )},
            {"role": "user", "content": json.dumps(state, allow_nan=False)},
        ],
    )
    return response.choices[0].message.content or ""


def qualifies(before, after, *, max_field_regression=.05):
    return (
        bool(after.get("valid"))
        and after["rms"] < before["rms"] - 1e-9
        and abs(after["effl"] / before["effl"] - 1) <= .01
        and all(y <= x * (1 + max_field_regression) + 1e-9
                for x, y in zip(before["rms_per_field_mm"], after["rms_per_field_mm"], strict=True))
        and all(y >= x - 1e-9 for x, y in zip(before["valid_ray_fraction_per_field"],
                                               after["valid_ray_fraction_per_field"], strict=True))
    )


def refine_with_model(lens, *, model=None, simulator=measure):
    model = model or os.environ["LENS_LLM_MODEL"]
    baseline = simulator(lens)
    report = {"model": model, "before": baseline, "after": baseline,
              "attempts": [], "trace_attempts": 1, "accepted": False}
    if not baseline.get("valid"):
        return lens, {**report, "status": "invalid_baseline"}
    menu = _menu(lens)
    if not menu:
        return lens, {**report, "status": "no_adjustable_surfaces"}
    rows = lens_to_surfaces(lens)
    guidance = []
    best_probe = baseline
    for index, (row, field, value, span) in enumerate(menu):
        measurements = []
        for step in (-.2, .2):
            metrics = simulator(_apply(lens, menu, {index: step}))
            report["trace_attempts"] += 1
            measurements.append({"step": step, **metrics})
            if qualifies(baseline, metrics) and metrics["rms"] < best_probe["rms"]:
                best_probe = metrics
        guidance.append({"variable": index, "surface": rows[row]["surface_num"],
                         "parameter": field, "value": value, "max_change": span,
                         "sensitivity": measurements})
    report["best_single_probe"] = best_probe
    state = {"fov": lens.get("fov"), "fnum": lens.get("fnum"),
             "baseline": baseline, "variables": guidance}
    proposals = _parse_proposals(_ask(model, state), len(menu))
    best_lens, best = lens, baseline
    for edits, reason in proposals:
        for scale in (1.0, .5, .25):
            candidate = _apply(lens, menu, edits, scale)
            metrics = simulator(candidate)
            report["trace_attempts"] += 1
            accepted = qualifies(baseline, metrics)
            attempt = {
                "edits": [
                    {"surface": rows[menu[i][0]]["surface_num"], "parameter": menu[i][1],
                     "before": menu[i][2], "after": candidate["surfaces"][menu[i][0]][menu[i][1]]}
                    for i in edits
                ],
                "scale": scale, "reason": reason, "metrics": metrics, "accepted": accepted,
            }
            report["attempts"].append(attempt)
            if accepted and metrics["rms"] < best["rms"]:
                best_lens, best = candidate, metrics
                report["best_attempt"] = len(report["attempts"])
    report.update(accepted=best_lens is not lens, after=best, status="evaluated")
    return best_lens, report


def compare_in_zemax(request, original, proposed, output, targets, *, cycles):
    """Compare equal-budget DLS runs from the original and model-edited seeds."""
    from zemax_campaign import _acceptance, _save
    from zemax_protocol import verified_metrics

    cases = {}
    for name, lens in (("control", original), ("argon", proposed)):
        print(f"Zemax {name}: load prescription and run {cycles} DLS cycles", flush=True)
        loaded = request("POST", "/load_lens", payload={
            "surfaces": lens_to_surfaces(lens), "fov": targets["fov"],
            "fnum": targets["fnum"], "stop_surface": lens.get("stop_surface"),
        }, timeout=45).json()
        if loaded.get("ok") is not True:
            raise ValueError(f"Bridge could not load the {name} prescription")
        metrics = verified_metrics(request("GET", "/metrics", timeout=30).json())
        _save(request, output / f"{name}_input.zmx")
        dls = request("POST", "/zemax_optimize", payload={
            "cycles": cycles, "target_effl": targets["effl"], "target_fnum": targets["fnum"],
        }, timeout=180).json()
        final = verified_metrics(dls)
        if dls.get("cycles_used") != cycles:
            raise ValueError("Zemax did not run the requested cycle count")
        _save(request, output / f"{name}_dls.zmx")
        cases[name] = {"before": metrics, "after": final, "cycles": cycles,
                       "warnings": dls.get("physics_warnings", [])}
        (output / f"{name}.json").write_text(json.dumps(cases[name], indent=2, allow_nan=False) + "\n")
    control = cases["control"]["after"]
    candidate = cases["argon"]["after"]
    checks = _acceptance(control, control, candidate, targets, field_slack=.05, min_gain_mm=1e-6)
    winner = "argon" if all(checks.values()) else "control"
    (output / "best.zmx").write_bytes((output / f"{winner}_dls.zmx").read_bytes())
    return {"cases": cases, "checks": checks, "winner": winner, "last_live": "argon"}
