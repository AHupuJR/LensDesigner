"""Sequential geometric ray tracing for local lens search."""

import ast
import json
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np


_CATALOG = json.loads(Path(__file__).with_name("glass_indices.json").read_text(encoding="utf-8"))
_GLASS_INDICES = _CATALOG["indices"]
_WAVELENGTH_COUNT = len(_CATALOG["wavelengths_um"])
_PRIMARY = 1


def _glass_indices(name):
    key = str(name or "AIR").upper().strip()
    if key == "AIR":
        return (1.0,) * _WAVELENGTH_COUNT
    if key not in _GLASS_INDICES:
        raise ValueError(f"Unknown optical glass: {key}")
    return _GLASS_INDICES[key]


class CDGMLibrary:
    def get_index(self, name):
        try:
            return _glass_indices(name)[_PRIMARY]
        except ValueError:
            return None


def lens_to_surfaces(lens):
    surfaces = lens["surfaces"]
    return ast.literal_eval(surfaces) if isinstance(surfaces, str) else surfaces


@dataclass(frozen=True)
class Surface:
    number: float
    curvature: float
    thickness: float
    semi_diameter: float
    indices: tuple[float, ...]
    conic: float
    coefficients: tuple[float, ...]


def _surface(row):
    number = float(row["surface_num"])
    radius = float(row.get("radius") or 0)
    curvature = 1 / radius if 1e-9 < abs(radius) < 1e9 else 0.0
    return Surface(
        number, curvature, float(row.get("thickness") or 0),
        float(row.get("semi_diameter") or 0),
        tuple(_glass_indices(row.get("material"))),
        float(row.get("conic") or 0),
        tuple(map(float, row.get("asphere_ai") or row.get("coefficients") or ())),
    )


def _stop_number(rows, requested):
    if requested is not None:
        value = float(requested)
        if not any(float(row["surface_num"]) == value for row in rows):
            raise ValueError("The specified aperture stop is missing")
        return value
    explicit = next((row["surface_num"] for row in rows if row.get("is_stop")), None)
    if explicit is not None:
        return float(explicit)
    candidates = [
        row for row in rows if str(row.get("material") or "AIR").upper().strip() == "AIR"
        and (abs(float(row.get("radius") or 0)) <= 1e-9
             or abs(float(row.get("radius") or 0)) >= 1e9)
        and float(row.get("semi_diameter") or 0) > 0
    ]
    if candidates:
        return float(min(candidates, key=lambda row: float(row["semi_diameter"]))["surface_num"])
    return None


def _first_order(surfaces, stop_number):
    # Reduced angle coordinates (height, n * slope).
    a, b, c, d = 1.0, 0.0, 0.0, 1.0
    index_in = 1.0
    pupil_z = 0.0
    for surface in surfaces:
        if surface.number == stop_number and abs(a) > 1e-12:
            pupil_z = b / a
        index_out = surface.indices[_PRIMARY]
        quadratic = surface.coefficients[0] if surface.coefficients else 0.0
        power = (index_out - index_in) * (surface.curvature + 2 * quadratic)
        c, d = c - power * a, d - power * b
        distance = surface.thickness / index_out
        a, b = a + distance * c, b + distance * d
        index_in = index_out
    if abs(c) <= 1e-12:
        raise ValueError("The prescription has no measurable optical power")
    return -index_in / c, pupil_z


def pupil_samples(ring_count):
    rings = [np.zeros((1, 2))]
    for ring in range(1, ring_count + 1):
        radius = ring / ring_count
        count = 6 * ring
        azimuth = np.arange(count) * (2 * np.pi / count)
        rings.append(radius * np.column_stack((np.cos(azimuth), np.sin(azimuth))))
    return np.concatenate(rings)


_PUPIL = pupil_samples(3)


def _sag(surface, radial_squared):
    curvature = surface.curvature
    root = np.sqrt(1 - (1 + surface.conic) * curvature**2 * radial_squared)
    sag = curvature * radial_squared / (1 + root)
    gradient = curvature / root
    for order, coefficient in enumerate(surface.coefficients, start=1):
        sag += coefficient * radial_squared**order
        gradient += 2 * order * coefficient * radial_squared**(order - 1)
    return sag, gradient


def _intersect(position, direction, vertex, surface):
    distance = (vertex - position[:, 2]) / direction[:, 2]
    if not surface.curvature and not surface.coefficients:
        return position + distance[:, None] * direction, np.zeros(len(distance)), np.isfinite(distance)
    # Solve the sag intersection from the vertex plane, retaining the near branch.
    for _ in range(12):
        point = position + distance[:, None] * direction
        x, y, z = point.T
        sag, gradient = _sag(surface, x*x + y*y)
        residual = z - vertex - sag
        active = np.isfinite(residual)
        if not np.any(active & (np.abs(residual) > 1e-9)):
            break
        slope = direction[:, 2] - gradient * (x * direction[:, 0] + y * direction[:, 1])
        distance -= residual / slope
    point = position + distance[:, None] * direction
    x, y, z = point.T
    sag, gradient = _sag(surface, x*x + y*y)
    converged = np.abs(z - vertex - sag) < 1e-7
    return point, gradient, converged


def _spot(surfaces, wavelength, angle, pupil_z, pupil_radius, object_distance, pupil):
    sine, cosine = math.sin(angle), math.cos(angle)
    position = np.zeros((len(pupil), 3))
    position[:, :2] = pupil_radius * pupil
    # Use the paraxial entrance pupil as the reference plane for field rays.
    position[:, 1] -= pupil_z * math.tan(angle)
    direction = np.tile((0.0, sine, cosine), (len(pupil), 1))
    if math.isfinite(object_distance):
        # Place the finite object at the same chief-ray angle at the pupil.
        object_y = -(object_distance + pupil_z) * math.tan(angle)
        position = np.tile((0.0, object_y, -object_distance), (len(pupil), 1))
        direction[:, :2] = pupil_radius * pupil
        direction[:, 1] -= object_y
        direction[:, 2] = object_distance + pupil_z
        direction /= np.linalg.norm(direction, axis=1)[:, None]
    valid = np.ones(len(pupil), dtype=bool)
    vertex, index_in = 0.0, 1.0
    with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
        for surface in surfaces:
            point, gradient, converged = _intersect(position, direction, vertex, surface)
            x, y = point[:, 0], point[:, 1]
            radial_squared = x*x + y*y
            valid &= converged
            if math.isfinite(surface.semi_diameter) and surface.semi_diameter > 0:
                valid &= radial_squared <= (surface.semi_diameter + 1e-7)**2
            position = point
            index_out = surface.indices[wavelength]
            if index_out != index_in:
                normal = np.column_stack((-gradient*x, -gradient*y, np.ones(len(x))))
                normal /= np.linalg.norm(normal, axis=1)[:, None]
                cosine_in = np.sum(direction * normal, axis=1)
                ratio = index_in / index_out
                cosine_out_squared = 1 - ratio**2 * (1 - cosine_in**2)
                valid &= (cosine_in > 0) & (cosine_out_squared >= 0)
                bend = np.sqrt(cosine_out_squared) - ratio * cosine_in
                direction = ratio * direction + bend[:, None] * normal
            index_in = index_out
            vertex += surface.thickness

        distance = (vertex - position[:, 2]) / direction[:, 2]
        points = position[:, :2] + distance[:, None] * direction[:, :2]
    valid &= (direction[:, 2] > 0) & (distance >= 0) & np.isfinite(points).all(axis=1)
    return points[valid], bool(valid[0]), float(valid.mean())


def paraxial_trace(surfaces, lens_meta, *, pupil=None):
    """Return paraxial focal length and polychromatic geometric spot RMS."""
    if not surfaces:
        raise ValueError("Empty prescription")
    if float(surfaces[0]["surface_num"]) == 0:
        if len(surfaces) < 4:
            raise ValueError("Expected object, optical surfaces and image")
        rows = surfaces[1:-1]
        object_distance = float(surfaces[0].get("thickness") or math.inf)
        if object_distance >= 1e5:
            object_distance = math.inf
        if object_distance <= 0 or math.isnan(object_distance):
            raise ValueError("Invalid object distance")
    elif lens_meta.get("source") == "scratch":
        rows = surfaces
        object_distance = math.inf
    else:
        raise ValueError("Expected a LensLib prescription with an object and image row")
    stop_number = _stop_number(rows, lens_meta.get("stop_surface"))
    prescription = [_surface(row) for row in rows]
    effl, pupil_z = _first_order(prescription, stop_number)
    fnum = float(lens_meta.get("fnum") or 0)
    half_fov = float(lens_meta.get("fov") or 2 * float(lens_meta.get("hfov") or 0)) / 2
    if not (math.isfinite(effl) and effl > 0 and math.isfinite(fnum) and fnum > 0 and 0 <= half_fov < 90):
        raise ValueError("Invalid focal length, field angle, or F-number")
    pupil_radius = effl / (2 * fnum)
    pupil = _PUPIL if pupil is None else pupil
    rms_by_field = []
    valid_fraction_by_field = []
    for fraction in (0.0, 0.7, 1.0):
        angle = math.radians(half_fov * fraction)
        spots = [_spot(prescription, wave, angle, pupil_z, pupil_radius, object_distance, pupil)
                 for wave in range(_WAVELENGTH_COUNT)]
        valid_fraction = min(item[2] for item in spots)
        valid_fraction_by_field.append(valid_fraction)
        if valid_fraction <= 0.5 or not all(item[1] for item in spots):
            rms_by_field.append(None)
            continue
        points = np.concatenate([item[0] for item in spots])
        centered = points - points.mean(axis=0)
        rms = float(np.sqrt(np.mean(np.sum(centered**2, axis=1))))
        rms_by_field.append(rms if math.isfinite(rms) else None)
    diagnostics = {
        "rms_per_field_mm": rms_by_field,
        "valid_ray_fraction_per_field": valid_fraction_by_field,
    }
    if any(rms is None for rms in rms_by_field):
        return {"valid": False, "msg": "An optical field lost the chief ray or most pupil rays",
                **diagnostics}
    return {
        "valid": True, "effl": effl, "rms": max(rms_by_field),
        "totr": sum(surface.thickness for surface in prescription),
        "y_image": effl * math.tan(math.radians(half_fov)),
        "aperture_radius": pupil_radius,
        **diagnostics,
    }
