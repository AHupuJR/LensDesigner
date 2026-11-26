"""Plan and verify a bounded sequence of live Zemax refinements."""

import json
import os
from pathlib import Path

import requests

from lensdesigner_config import gateway_headers
from zemax_protocol import verified_metrics


MODES = ("nominal", "faster_aperture")
CYCLES = (5, 10)


def choose_plan(model, metrics, best, targets, rounds, options):
    from openai import OpenAI

    url = os.environ["LENS_LLM_BASE_URL"]
    client = OpenAI(
        base_url=url, api_key=os.environ["LENS_LLM_API_KEY"],
        default_headers=gateway_headers(url), max_retries=0, timeout=35,
    )
    state = {
        "current": metrics, "best": best, "targets": targets,
        "previous_rounds": rounds[-4:], "permitted_plans": options,
    }
    response = client.chat.completions.create(
        model=model, temperature=0, max_tokens=1024,
        messages=[
            {"role": "system", "content": (
                "Select one permitted Zemax DLS plan to reduce worst-field RMS "
                "without worsening working F-number, EFFL, or individual fields. "
                "The actual F-number is measured separately. A faster aperture target "
                "reduces the soft F-number anchor by 2%. Use the previous trends, "
                "especially when improvement has plateaued. Output JSON only with "
                "mode, cycles, and reason (at most 100 characters)."
            )},
            {"role": "user", "content": json.dumps(state, allow_nan=False)},
        ],
    )
    answer = (response.choices[0].message.content or "").strip()
    if answer.startswith("```"):
        lines = answer.splitlines()
        answer = "\n".join(lines[1:-1])
    decision = json.loads(answer)
    if not isinstance(decision, dict):
        raise ValueError("Planner returned a non-object plan")
    pair = {"mode": decision.get("mode"), "cycles": decision.get("cycles")}
    if pair not in options or type(pair["cycles"]) is not int:
        raise ValueError("Planner selected a plan outside the permitted menu")
    return {**pair, "reason": str(decision.get("reason", ""))[:120], "source": "model"}


def _acceptance(initial, best, candidate, targets, *, field_slack, min_gain_mm):
    return {
        "rms_gain": best["worst_rms_mm"] - candidate["worst_rms_mm"] >= min_gain_mm,
        "effl": abs(candidate["effl"] / targets["effl"] - 1) <= .02,
        "fov": abs(candidate.get("fov", 0) / targets["fov"] - 1) <= .001,
        "fnum_nonregression": candidate["fnum"] <= best["fnum"] + .002,
        "field_nonregression": (
            len(initial["rms_per_field_mm"]) == len(candidate["rms_per_field_mm"])
            and all(y <= x * (1 + field_slack) + 1e-9
                    for x, y in zip(initial["rms_per_field_mm"], candidate["rms_per_field_mm"]))
        ),
    }


def _save(request, output):
    response = request("POST", "/save_zmx", payload={"download": True}, timeout=30)
    if not response.content or "attachment" not in response.headers.get("Content-Disposition", ""):
        raise ValueError("Bridge did not return a ZMX attachment")
    temporary = output.with_suffix(".tmp")
    temporary.write_bytes(response.content)
    temporary.replace(output)


def converge(request, output: Path, targets, *, max_rounds, stall_rounds, min_gain_mm, field_slack,
             reference=None, announce=print):
    """Optimize the active prescription, keeping the best verified snapshot."""
    model = os.environ["LENS_LLM_MODEL"]
    initial = verified_metrics(request("GET", "/metrics", timeout=20).json())
    if reference is not None and initial != reference:
        raise ValueError("Active Zemax metrics differ from the supplied reference")
    if "fov" not in initial or abs(initial["fov"] / targets["fov"] - 1) > .001:
        raise ValueError("Active Zemax prescription has a different field of view")
    output.mkdir(parents=True)
    _save(request, output / "initial.zmx")
    (output / "best.zmx").write_bytes((output / "initial.zmx").read_bytes())
    report = {
        "model": model, "targets": targets, "initial": initial, "best": initial, "best_round": 0,
        "rounds": [], "min_gain_mm": min_gain_mm, "field_slack": field_slack,
        "stop_reason": "round_limit", "max_rounds": max_rounds, "stall_rounds": stall_rounds,
    }

    def persist():
        path = output / "report.json"
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + "\n",
                             encoding="utf-8")
        temporary.replace(path)

    persist()
    current = initial
    stalled = 0
    tried = set()
    for number in range(1, max_rounds + 1):
        options = [{"mode": mode, "cycles": cycles}
                   for mode in MODES for cycles in CYCLES if (mode, cycles) not in tried]
        try:
            plan = choose_plan(model, current, report["best"], targets, report["rounds"], options)
        except Exception as error:
            report.update(stop_reason="planner_failed", error_type=type(error).__name__)
            persist()
            break
        tried.add((plan["mode"], plan["cycles"]))
        payload = {
            "cycles": plan["cycles"], "target_effl": targets["effl"],
            "target_fnum": targets["fnum"] * (.98 if plan["mode"] == "faster_aperture" else 1),
        }
        row = {"number": number, "plan": plan, "payload": payload, "before": current}
        report["rounds"].append(row)
        persist()
        announce(f"Round {number}: {plan['cycles']} DLS cycles, F/# anchor {payload['target_fnum']:.3f}")
        try:
            raw = request("POST", "/zemax_optimize", payload=payload, timeout=180).json()
            row["warnings"] = raw.get("physics_warnings", [])
            row["cycles_used"] = raw.get("cycles_used")
            row["merit_before"] = raw.get("merit_before")
            row["merit_after"] = raw.get("merit_after")
            current = verified_metrics(raw)
            row["after"] = current
            snapshot = output / f"round_{number:02d}.zmx"
            _save(request, snapshot)
        except (ValueError, OSError, requests.RequestException) as error:
            row["error_type"] = type(error).__name__
            report["stop_reason"] = "bridge_or_measurement_failed"
            persist()
            break
        checks = _acceptance(initial, report["best"], current, targets,
                             field_slack=field_slack, min_gain_mm=min_gain_mm)
        row.update(accepted=all(checks.values()), checks=checks, snapshot=snapshot.name)
        if row["accepted"]:
            pending = output / "best.tmp"
            pending.write_bytes(snapshot.read_bytes())
            pending.replace(output / "best.zmx")
            report.update(best=current, best_round=number)
            stalled = 0
            tried.clear()
        else:
            stalled += 1
        report["last_live_round"] = number
        announce(f"Round {number}: worst RMS {current['worst_rms_mm'] * 1000:.2f} um, "
                 f"{'accepted' if row['accepted'] else 'rejected'}")
        if stalled >= stall_rounds:
            report["stop_reason"] = "no_acceptable_gain"
            persist()
            break
        persist()
    return report
