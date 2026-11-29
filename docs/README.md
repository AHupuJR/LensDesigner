# LensDesigner project website

This directory contains the static project page at
https://ahupujr.github.io/LensDesigner/.

## Preview locally

From the repository root:

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Open http://127.0.0.1:8765/. No build step or JavaScript dependencies are required.

## Edit and publish

- Edit `index.html` for the paper description, authors, links, and citation.
- Edit `downloads.html` for downloadable results and skill-snapshot release status.
- Edit `assets/style.css` for desktop and mobile layouts.
- `assets/main.js` provides the citation copy button. The citation remains readable without JavaScript.
- Paper images are stored locally in `assets/images/`; attribution is included in the page footer.
- Keep the Google Drive mirror and LensArena release status consistent with the repository README.

The private LensDesigner repository cannot host Pages on the current GitHub plan.
The public site is therefore published from the `LensDesigner/` directory of
`AHupuJR/AHupuJR.github.io`, whose `main` branch is already served by GitHub Pages.
After editing this source, copy `index.html`, `downloads.html`, and the `assets/` directory into that
directory in the public homepage repository, then commit and push there. Do not
copy the Python project or its private configuration files.

If this repository later supports Pages, the same page can be served directly
from `main:/docs`. The `.nojekyll` file supports plain static hosting. If the URL
changes, update the canonical URL and Open Graph image URL in `index.html` and
the project link in the main README.
