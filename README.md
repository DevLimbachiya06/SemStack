# SemStack

**MAHE Dubai CSE GPA & Marks Planner**

SemStack is a GPA, CGPA, and reverse target-SGPA marks planner built for B.Tech CSE Honours, Regulation 2022 (Revised 2024), at MAHE Dubai.

## Features

- Eight pre-loaded semesters with optional Minor and Honours tracks.
- Theory 50+50 and lab 60+40 evaluation, plus a theory end-semester /100 mode scaled to /50.
- Target SGPA reverse solver with individual course grade locking and marks feasibility indicators.
- Credit-weighted CGPA planning, completed-semester SGPA overrides, and a CGPA trend chart.
- Editable grading cutoffs and grade points.
- Responsive Light/Dark glassmorphism interface.
- Browser-local autosave and JSON export/import with `semstack-backup-YYYY-MM-DD.json` filenames.

The reverse solver assigns a uniform grade to unlocked courses to meet the target average; it does not optimize every possible combination of course grades. Review individual course feasibility indicators as well as the overall target banner. Preloaded marks are examples; replace them with your own.

## Run locally

Open `index.html` directly in a modern browser, or serve this folder:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>. No build step, package installation, CDN, or backend is required. CSS, JavaScript, and SVG charts are embedded; typography uses system font fallbacks.

## Deploy

Import this repository into Cloudflare Pages or Vercel as a static site. Select no framework, leave the build command empty, and serve the repository root (`.`). The entry point is `index.html`.

## Saved data

State is saved under `semstack_planner_v1`. On first load, SemStack copies a valid legacy `mahe_dubai_cse_planner_v1` save if the new key is absent. Existing SemStack data always takes precedence; the legacy backup remains untouched. Migration works only on the same browser origin. Export JSON before moving from a local file or another domain, then import it at the new address.

This is an independent planning aid, not an official MAHE result calculator. Relative grading and curriculum requirements may vary; verify against current university guidance.
