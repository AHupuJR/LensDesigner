"""Index the built-in optical skills already shipped in the checkout."""

import re

from lens_skills_full import LENS_SKILLS

_sections = re.split(r"(?m)^【(Skill \d+)】\s*([^\n]+)\n", LENS_SKILLS)
LENS_SKILLS_FULL = {
    f"{number}: {title.strip()}": detail.strip().removesuffix("---").rstrip()
    for number, title, detail in zip(_sections[1::3], _sections[2::3], _sections[3::3])
}
SKILL_SUMMARIES = {
    name: detail.splitlines()[0] for name, detail in LENS_SKILLS_FULL.items()
}
