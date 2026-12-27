# SemStack

**A customizable GPA, marks and curriculum planner for university students.**

A responsive, browser-local single-page app with a light-first frosted glass UI and a Dark mode toggle. No build step or backend is required. An included B.Tech (Honours) Computer Science & Engineering starter curriculum, Regulation 2022 (Revised 2024), is populated across eight semesters. Treat it as a starting template, not a universal curriculum; import or enter your own courses, credits and grading rules.

## Programs and planning

- School/program selectors, year/semester selectors, and quick semester pills.
- Data-entry placeholders for B.Tech IT, Mechatronics, Civil, Mechanical, Electrical & Electronics, BBA, B.Des and B.Sc Biotechnology. Add any other school, degree or regulation with **Add program**.
- Placeholder programs show **Needs course & credit data** and never contribute fabricated credits to calculations. These records are templates, not a complete or current admissions catalogue. Confirm current program offerings, course details and grading rules with your own institution.
- Credit-weighted SGPA and CGPA, completion tracking, SGPA overrides, semester notes/deadlines, and an SVG CGPA trend.
- Theory defaults to **End-Sem /100 scaled to /50**, plus /50 theory mode; labs default to 60 internal + 40 external; both weights are editable per course. Stored exam marks use the course-specific weighted maximum, so switching display modes does not change GPA. Existing saves retain their selected scheme.
- Reverse target-SGPA solver with per-course locks, inline internal edits synchronized with the marks table, impossible/already-secured indicators, per-row internal reset, and auto-fill of required externals.
- Editable grade cutoffs and grade points, per-program plans, profile backups, and curriculum JSON export/import.

The reverse solver searches feasible mixed-grade combinations by credit points and actual attainable marks. It minimizes normalized required exam marks or squared requirements (balanced mode). Discrete grade bands mean some adjacent targets legitimately share an optimal plan. It never guarantees a university result; confirm grading rules before planning. New profiles and curriculum exports exclude example scores.

## Run locally

Serve the repository with a local HTTP server. ES modules and fetched JSON require HTTP(S); opening `index.html` directly with `file://` is no longer supported:

```sh
python -m http.server 8000
```

Open <http://localhost:8000>. No bundler, dependency installation, transpilation or build command is needed. The browser loads native ES modules plus `data/streams.json` and the referenced CSE curriculum. The planner, guest mode and manual entry need no external service after those local resources load. PDF.js loads from its pinned CDN on demand; configured Firebase authentication requires internet access. Browser password profiles use Web Crypto over HTTPS or localhost.

The public release at [sem-stack.pages.dev](https://sem-stack.pages.dev/) builds from GitHub `main` on Cloudflare Pages. The build runs regression checks, copies only runtime assets into `dist/`, and resets bundled sample marks and completed-semester overrides in the deployed copy. Keep `styles/`, `data/` and `js/` alongside `index.html` when deploying elsewhere, and use empty starting marks for public releases. Asset and JSON URLs resolve relative to their modules, so the app also works under a URL subdirectory.

## Authentication and profiles

The default adapter is explicitly **local demo mode**:

- Sign up with a student ID/email and a throwaway password; sign in again on the same browser. Demo accounts store a salted Web Crypto PBKDF2 password verifier, never a plaintext password.
- Guest mode works immediately. Without Firebase configuration, **Continue with Google / Gmail** enters a clearly labeled Guest profile; it does not simulate Google authentication or ask for Google credentials.
- Remember-me stores the session in localStorage. Otherwise the session uses sessionStorage and ends when its tab/session closes. Log out to switch profiles. Guest data uses a shared Guest profile on that browser.
- Plans are scoped to `semstack_user_<id>_data`. Browser demo profiles are a convenience, not production access control. Anyone with browser access can inspect stored data. There is no cloud data sync.

To enable real Firebase authentication, edit the public client configuration in `js/config.js`:

```js
const config = {
  auth: {
    provider: 'firebase',
    firebase: {
      apiKey: 'YOUR_PUBLIC_FIREBASE_WEB_API_KEY',
      authDomain: 'YOUR_PROJECT.firebaseapp.com',
      projectId: 'YOUR_PROJECT',
      appId: 'YOUR_WEB_APP_ID'
    }
  },
  pdf: {
    moduleUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
    workerUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
  }
};
export default config;
```

Enable Email/Password and Google providers in Firebase Console and authorize your host domain. In configured mode, credentials require email, and Google uses the official Firebase popup flow. Actual provider errors stay errors; they never silently downgrade to a demo account. Guest remains an explicit option. This flow is implemented but has not been verified against a live Firebase project because no project configuration was supplied.

See [Firebase Google authentication](https://firebase.google.com/docs/auth/web/google-signin) and [session persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence). `js/auth.js` is the adapter boundary for a future Supabase provider. Never put service-account keys or OAuth client secrets in this static application. Adding cloud storage later also requires server-side authorization/security rules.

## Import a curriculum

1. Choose a program, then **Import curriculum from PDF**, or use **Add program**.
2. Select a searchable PDF (up to 20 MB / 150 pages), add rows manually, or paste extracted table text.
3. Review the staging table: semester, course code, name, credits, and Theory/Lab. Fix missing credits, remove duplicate rows and check ambiguous course types.
4. Enter/confirm the regulation, check the review confirmation, and choose **Save to Stream**. That program becomes active immediately, with /100 theory mode and empty marks.
5. Export curriculum JSON for reuse or review in the repository. Profile backups separately include marks, preferences and notes.

Saving replaces the selected program's curriculum and marks **only in your current profile**. To extend a partial curriculum, use **Grading & data → Edit current courses manually** and include the existing rows. Export a backup first if preserving marks matters. Only loaded semesters participate in CGPA projections; importing two semesters does not imply a complete degree.

[PDF.js](https://github.com/mozilla/pdf.js) reads positioned text cells locally. The parser recognizes ordinal, Roman and numeric semester headings, course codes and trailing credit/L-T-P-C columns. Extraction is heuristic: all rows must be reviewed. Image-only/scanned PDFs need OCR elsewhere or manual entry; DOCX must be exported to PDF first. Cancel and CDN/network failures leave staged data unsaved. The source document is never uploaded by SemStack.

## Data schema and migration

`data/streams.json` is the master program index. The active CSE record references `./cse-2022.json`, which contains all eight supplied semesters. Placeholder records have empty semesters until a user imports or enters a curriculum. `storage.js` loads these files before hydration and normalizes them into the existing v2 profile shape:

```js
{
  streams: [{
    id, school, programName, degreeType, regulation,
    status: 'active' | 'coming_soon',
    semesters: [{ id, name, completed, overrideSGPA, courses: [
      { id, code, name, type, credits, internal, external }
    ] }]
  }],
  plans: { [programId]: { semester, scheme, targetSGPA, targetCGPA, locks, notes } }
}
```

The first new profile copies a valid original `semstack_planner_v1` (or the earlier institution-specific legacy key) save, once. Its source is preserved, existing v2 profile data wins, and other new profiles start fresh. `semstack_v1_migrated_to` records that one-time migration. Old JSON backups can also be restored through **Grading & data**. All new persistent/session keys use `semstack_`.

Storage is origin-specific. Export before changing browsers, domains, or from local files to a hosted site. Backups contain personal marks and notes; keep them private. Corrupt profile saves are not silently overwritten.

## Folder structure

```text
SemStack/
├── index.html             # UI shell; one native module entry point
├── styles/
│   ├── main.css           # Base component styles
│   └── workspace.css      # Responsive design tokens, hierarchy and restrained motion
├── data/
│   ├── streams.json       # Master school/program index and curriculum references
│   └── cse-2022.json      # Full supplied CSE Honours Reg 2022, Revised 2024 curriculum
├── js/
│   ├── app.js             # Bootstrap, rendering, event wiring, tabs and theme
│   ├── calc.js            # Pure GPA/CGPA, grade, scaling and reverse-solver math
│   ├── storage.js         # Profile persistence, validation, migration and JSON I/O
│   ├── auth.js            # Existing demo/Firebase adapter, now an ES module
│   ├── config.js          # Public client configuration; default ES export
│   └── pdf-import.js      # Existing PDF.js extraction and parser, now an ES module
├── tests/
│   ├── core.test.mjs      # Calculator, solver, scaling and parser regression tests
│   └── storage.test.mjs   # JSON loading, persistence, migrations and backup tests
├── README.md
└── .gitignore
```

`index.html` loads `./styles/main.css` and `./styles/workspace.css`, followed by a single `<script type="module" src="./js/app.js"></script>`. All application dependencies use explicit imports/exports; there are no `window.SemStack*` application globals. Auth and PDF helpers remain separate modules to retain those features without folding them back into `app.js`. `config.js` still accepts an optional preloaded `globalThis.SEMSTACK_CONFIG` override for existing deployments.

`calc.js` does not access the DOM or browser storage. `storage.js` owns localStorage/sessionStorage, profile serialization, the unchanged v1/v2 migration rules, validation and JSON downloads/imports. It does not render UI; `app.js` displays its results and errors. Existing saved profiles and exported JSON retain their version, keys and structure.

Catalog loading failure keeps the splash visible with **Retry loading**; no profile data is modified until the required JSON is available.

## Interface design

The workspace uses CSS and native Web Animations rather than third-party animation runtimes: desktop program rail, tablet toolbar, and phone-sized course-entry layouts; active navigation underlines, focused controls, and brief change feedback. Reduced-motion settings disable animation. Calculations, curriculum, storage and authentication are unchanged.

## Checks

Run calculation, parser and storage regression checks with Node.js 22.7+ (no packages to install):

```sh
node --test tests/core.test.mjs tests/storage.test.mjs
```

Browser verification covers signup/login, profile isolation and persistence, migration, /100 math, inline solver edits, manual activation, a generated curriculum PDF through the real PDF.js CDN, JSON backup flows, mobile/desktop layouts and keyboard interaction. The ES module refactor is also compared against the preceding version at 390×844 and 1440×900 for sign-in, every planner tab, Dark mode, empty programs and import staging. Local screenshots and review reports are excluded from git.

Independent academic planning aid; verify regulations, curriculum credits, grading and final results with your own university.

## University expansion and accuracy

- **MAHE Dubai:** supplied CSE curriculum template; verify cohort rules and thresholds via official documents.
- **NUS:** [2026/27 CS curriculum](https://www.comp.nus.edu.sg/cug/per-cohort/cs/cs-26-27/) and [grading policy](https://www.nus.edu.sg/registrar/academic-information-policies/undergraduate-students/academic-structure-grading). Selected courses can be reviewed in the import dialog. Confirm numerical cutoffs locally; the solver requires a five-point scale.
- **UCL:** [CS BSc programme](https://www.ucl.ac.uk/study/prospective-students/undergraduate/courses/computer-science-bsc) and [classification rules](https://www.ucl.ac.uk/study/current-students/academic-manual/chapters/chapter-4-assessment-framework-taught-programmes/section-4-classification). Indicative modules only. The GPA solver is disabled for this programme until classification rules are supported.

Source entries are curated partial samples, not a certified catalogue. New profiles start with illustrative grading rules and require explicit confirmation in Grading & data before the required-marks solver runs. Per-course weights, exam minimum, weighted mark increment, GPA exclusions and official grade points can be set by clicking Edit or right-clicking a course. Marks and analytics distinguish missing results from scores of zero. Neither predicted marks nor custom overrides are official grades.

Future scale: maintain a versioned institution/program/cohort registry with source URLs, effective dates, reviewers and verified assessment policies; add institution-specific classification/repeat-policy adapters; implement secure authenticated storage with per-user authorization and reproducible anonymized regression fixtures; expand coverage only upon verification. Do not scrape or publish private student marksheets.

## Import academic results

Open **Marks & courses**, choose the relevant program and semester, and select **Import results PDF**. This is separate from the curriculum importer and does not replace courses or unrelated marks.

- Reads selectable-text PDFs locally using PDF.js; image-only pages use browser-local Tesseract OCR. PNG/JPEG/WebP/BMP image upload and force-OCR mode are supported. The first load needs internet access to download the engines and English language model. Supports SLcM-style internal totals, grade-sheet rows, and clearly labelled internal / exam / total / grade / grade-point table columns.
- Matches existing courses by code or exact name, filters explicitly detected semester headings, stages ambiguous or duplicate rows, and allows manual matching and correction. Select Add as new course to stage missing subjects; confirm course code, name, credits and coursework weight. Empty programs can create a semester with their first results. The full-screen review workspace uses a responsive card grid with only vertical scrolling. For multi-semester files, import each semester separately. Never assume missing grades, marks or credit values.
- Review weighted component marks (not normalized /100 exam display), achieved total /100, recorded grade label and GPA points, and GPA exclusion before applying. Blank fields leave existing values unchanged. Confirm suggested grade points against the official grade scale.
- Optionally enter or import official semester GPA and mark the semester completed. Recorded grade points and achieved totals remain separate from hypothetical marks; unavailable split scores remain blank.
- Image-only scans use OCR automatically when a page has little selectable text; force OCR for mixed or poorly recognized PDFs. Review all recognized text, especially grades and decimals. OCR is currently English and limited to 30 scanned PDF pages per import.
- Results persist in the current browser profile and are included in private profile backups, but excluded from curriculum-only exports. The source PDF and extracted text are not saved or uploaded.

## OCR reliability and semester matching

- Numeric totals split onto the next line are joined only when the line explicitly says Marks Obtained. Component subtables do not substitute for the published total.
- Grade-sheet rows stop at the summary / grading legend, and explicit GPA-exclusion footnotes are respected. Detached grades require review.
- Text-rich PDFs with missing grade cells now trigger OCR automatically. OCR reads word bounding boxes, retries incomplete grade tables with contrast enhancement, and crops individual missing grade cells when the PDF text geometry exposes a grade-column header. OCR recovery and conflicting values are staged for explicit review. If OCR fails but selectable text exists, the selectable text remains available.
- A subject found in another semester is offered as a move instead of a duplicate, preserving the existing course ID and marks. Moves only apply after review. The import semester selector allows repeated imports from a single multi-semester transcript.
- Real-document regression testing uses private local inputs. No personal transcript values are embedded in source files or public test fixtures.
