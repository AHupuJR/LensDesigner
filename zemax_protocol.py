"""Validate measurements and score the Zemax reproduction."""

import math


def verified_metrics(payload):
    if payload.get("fallback_paraxial") or payload.get("mode") == "paraxial":
        raise ValueError("No completed Zemax DLS measurement")
    warnings = payload.get("physics_warnings") or []
    if any("RMS异常" in warning or "负后焦距" in warning for warning in warnings):
        raise ValueError("Zemax flagged invalid geometry or ray tracing")

    def positive(value, name, upper):
        try:
            value = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Missing or invalid {name}") from exc
        if not math.isfinite(value) or not 0 < value < upper:
            raise ValueError(f"Out-of-range {name}: {value}")
        return value

    rms = payload.get("rms_per_field_mm")
    if not isinstance(rms, list) or len(rms) < 3:
        raise ValueError("Expected measurements at three field points")
    rms = [positive(value, "field RMS", 1e4) for value in rms]
    metrics = {
        "source": "zemax_truth",
        "effl": positive(payload.get("effl"), "EFFL", 1e6),
        "fnum": positive(payload.get("fnum"), "working F-number", 100),
        "rms_per_field_mm": rms,
        "worst_rms_mm": max(rms),
    }
    # Older Windows bridges did not report this field. A FOV target
    # therefore stays unverified with one of those bridges.
    if payload.get("fov_deg") is not None:
        metrics["fov"] = positive(payload["fov_deg"], "full field angle", 180)
    return metrics


def assess(metrics, targets):
    """Use the original DLS EFFL and F-number tolerances."""
    checks = {}
    for key, tolerance in (("effl", 0.02), ("fnum", 0.10), ("fov", 0.001)):
        if key in targets:
            measured = metrics.get(key)
            checks[key] = measured is not None and abs(measured - targets[key]) <= tolerance * targets[key]
    if "rms_target" in targets:
        checks["rms"] = metrics["worst_rms_mm"] <= targets["rms_target"]
    return {"checks": checks, "passed": all(checks.values()) if checks else None}
