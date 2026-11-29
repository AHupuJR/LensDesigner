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
- Edit `assets/style.css` for desktop and mobile layouts.
- `assets/main.js` provides the citation copy button. The citation remains readable without JavaScript.
- Paper images are stored locally in `assets/images/`; attribution is included in the page footer.
- Keep the Google Drive mirror and LensArena release status consistent with the repository README.

GitHub Pages publishes the `docs/` directory from `main`. Changes are published
when committed and pushed to that branch. The `.nojekyll` file keeps this a plain
static site. If the repository is renamed or moved, update the canonical URL and
Open Graph image URL in `index.html` and the project link in the main README.
