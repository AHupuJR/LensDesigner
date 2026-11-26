"""Retrieval prompts reconstructed from LensDesigner Appendix C."""

RETRIEVAL_SELECTION_PROMPT = """Select up to five viable seed lenses for FOV={fov_target} deg
and F/{fnum_target}. Prefer compatible FOV, then an aperture that can be
stopped down rather than opened up. Consider RMS and avoid near duplicates
when equally close alternatives exist. Return only a JSON array of lens_idx
values chosen from these candidates:
{candidates_json}
"""

RETRIEVAL_SKILLS_FULL = {
    "Skill R1: Optics-aware seed selection": "Rank by optical distance. Favor a close FOV and a seed fast enough to stop down.",
    "Skill R2: OOD recovery": "Inspect the seed and aperture first. Align focal length, set the target field and F-number, then verify in Zemax. Switch seeds if full-field traces fail.",
    "Skill R3: EFFL差距处理": "Scale radii, thicknesses and clear apertures together to match EFFL before local optimization.",
}
RETRIEVAL_SKILL_SHORT = RETRIEVAL_SKILLS_FULL["Skill R2: OOD recovery"]
