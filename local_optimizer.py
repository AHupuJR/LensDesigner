"""Constrained prescription refinement before handing off to the simulator."""

import copy
from time import perf_counter

import numpy as np

from _vendor.least_squares import solve
from optical_calculator import lens_to_surfaces


class _BudgetReached(Exception):
    pass


def _variables(lens, rows, radius_fraction):
    """Tune front and back refracting surfaces and the final air gap."""
    last = len(rows) - (1 if lens.get("source") == "scratch" else 2)
    first = 0 if lens.get("source") == "scratch" else 1
    variables = []
    gap = float(rows[last].get("thickness") or 0.0)
    if gap > 0.05:
        variables.append((last, "thickness", gap, min(0.25, gap * 0.1)))

    n_in = "AIR"
    for index in range(first, last + 1):
        row = rows[index]
        n_out = str(row.get("material") or "AIR").strip().upper()
        radius = float(row.get("radius") or 0)
        if n_in != n_out and 1e-3 < abs(radius) < 1e8:
            variables.append((index, "radius", radius, abs(radius) * radius_fraction))
        n_in = n_out
    return variables


def refine(lens, measure, *, budget=96, radius_fraction=0.02, fov=None, fnum=None):
    """Return an independently assessed candidate and a receipt."""
    started = perf_counter()
    trial = copy.deepcopy(lens)
    if fov is not None:
        trial["fov"] = fov
    if fnum is not None:
        trial["fnum"] = fnum
    baseline = measure(trial)
    calls = 1
    best = baseline
    result = {"before": baseline, "after": baseline, "accepted": False}

    def finish():
        result.update(trace_attempts=calls, elapsed_ms=round(1000 * (perf_counter() - started), 2))
        return result

    if not baseline.get("valid"):
        result["status"] = "invalid_initial_trace"
        fractions = baseline.get("valid_ray_fraction_per_field")
        if fractions and trial.get("fnum"):
            target_fnum = float(trial["fnum"])
            result["aperture_diagnostic"] = []
            for factor in (1.1, 1.25, 1.5, 2.0):
                if calls >= budget:
                    break
                relaxed_fnum = round(target_fnum * factor, 6)
                relaxed = measure({**trial, "fnum": relaxed_fnum})
                calls += 1
                result["aperture_diagnostic"].append({
                    "fnum": relaxed_fnum,
                    "valid": bool(relaxed.get("valid")),
                    "valid_ray_fraction_per_field": relaxed.get("valid_ray_fraction_per_field"),
                })
                if relaxed.get("valid"):
                    break
        return finish()

    rows = lens_to_surfaces(trial)
    trial["surfaces"] = rows
    variables = _variables(trial, rows, radius_fraction)
    if not variables:
        result["status"] = "no_adjustable_surfaces"
        return finish()
    field_limits = np.asarray(baseline["rms_per_field_mm"]) * 1.05
    throughput = np.asarray(baseline["valid_ray_fraction_per_field"])
    effl = baseline["effl"]
    rms_scale = max(baseline["rms"], 1e-6)
    count = len(variables)
    best_x = np.zeros(count)
    memo = {}

    def apply(values):
        for value, (index, field, start, span) in zip(values, variables, strict=True):
            rows[index][field] = start + float(value) * span

    def evaluate(values):
        nonlocal calls, best, best_x
        key = tuple(values)
        if key in memo:
            return memo[key]
        if calls >= budget:
            raise _BudgetReached
        apply(values)
        current = measure(trial)
        calls += 1
        vector = merit(current)
        memo[key] = vector
        if current.get("valid") and passes(current) and current["rms"] < best["rms"] - 1e-9:
            best, best_x = current, values.copy()
        return vector

    def passes(current):
        return (
            abs(current["effl"] / effl - 1) <= 0.01
            and np.all(np.asarray(current["rms_per_field_mm"]) <= field_limits + 1e-9)
            and np.all(np.asarray(current["valid_ray_fraction_per_field"]) >= throughput - 1e-9)
        )

    def merit(current):
        if not current.get("valid"):
            return np.full(11, 10.0)
        field_rms = np.asarray(current["rms_per_field_mm"])
        current_throughput = np.asarray(current["valid_ray_fraction_per_field"])
        drift = current["effl"] / effl - 1
        return np.r_[
            field_rms / rms_scale,
            2 * current["rms"] / rms_scale,
            10 * drift,
            12 * np.maximum(field_rms - field_limits, 0) / rms_scale,
            12 * np.maximum(throughput - current_throughput, 0),
        ]

    def jacobian(values):
        center = evaluate(values)
        columns = []
        for index in range(count):
            trial_values = values.copy()
            step = 0.075 if values[index] <= 0.925 else -0.075
            trial_values[index] += step
            columns.append((evaluate(trial_values) - center) / step)
        return np.column_stack(columns)

    memo[tuple(best_x)] = merit(baseline)
    try:
        # Cheap two-sided probes give the solver a viable starting point even
        # when clipping makes the derivative at the initial point unreliable.
        for index in range(count):
            origin = best_x.copy()
            for step in (-0.1, 0.1):
                values = origin.copy()
                values[index] = np.clip(origin[index] + step, -1, 1)
                evaluate(values)
        if calls + count < budget:
            solve(evaluate, best_x, (-1.0, 1.0),
                  max_evaluations=budget - calls, jacobian=jacobian)
        # Spend any unused budget on guardrail-compliant coordinate moves.
        for distance in (0.2, 0.05):
            for index in range(count):
                origin = best_x.copy()
                for sign in (-1, 1):
                    values = origin.copy()
                    values[index] = np.clip(origin[index] + sign * distance, -1, 1)
                    evaluate(values)
    except _BudgetReached:
        pass
    accepted = best is not baseline
    if accepted:
        apply(best_x)
        result["surfaces"] = rows
    result.update(after=best, accepted=accepted, status="improved" if accepted else "no_improvement")
    return finish()
