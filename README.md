# SemStack

**A multi-program GPA, marks and curriculum planner for MAHE Dubai.**

A responsive, browser-local single-page app with a light-first frosted glass UI and a Dark mode toggle. No build step or backend is required. The supplied B.Tech (Honours) Computer Science & Engineering curriculum, Regulation 2022 (Revised 2024), is fully populated across eight semesters.

## Programs and planning

- School/program selectors, year/semester selectors, and quick semester pills.
- Data-entry placeholders for B.Tech IT, Mechatronics, Civil, Mechanical, Electrical & Electronics, BBA, B.Des and B.Sc Biotechnology. Add any other school, degree or regulation with **Add program**.
- Placeholder programs show **Needs course & credit data** and never contribute fabricated credits to calculations. These records are templates, not a complete or current admissions catalogue. Check current offerings with [MAHE Dubai](https://www.manipaldubai.com/programs).
- Credit-weighted SGPA and CGPA, completion tracking, SGPA overrides, semester notes/deadlines, and an SVG CGPA trend.
- Theory defaults to **End-Sem /100 scaled to /50**, plus /50 theory mode; labs remain 60 internal + 40 external. Stored theory externals always use /50, so switching display modes does not change GPA. Existing saves retain their selected scheme.
- Reverse target-SGPA solver with per-course locks, inline internal edits synchronized with the marks table, impossible/already-secured indicators, per-row internal reset, and auto-fill of required externals.
- Editable grade cutoffs and grade points, per-program plans, profile backups, and curriculum JSON export/import.

The reverse solver uses a conservative uniform grade for unlocked courses. It is not a global optimizer over all grade combinations. Course rows report actual marks feasibility; the summary includes locks and attainable marks. Preloaded CSE marks and completed-semester overrides are examples from the supplied planner. Replace them with your own results.

## Run locally

Open `index.html`, or serve the repository (recommended for password profiles, PDF imports and configured OAuth):

```sh
python -m http.server 8000
```

Open <http://localhost:8000>. The planner, guest mode and manual entry use local files only. PDF.js is loaded on demand from a pinned CDN; configured Firebase authentication requires internet access. Browser password profiles use Web Crypto, which requires HTTPS or localhost in browsers that restrict it on `file:` URLs.

Deploy the repository root to Cloudflare Pages, Vercel or any static host: no framework, no build command, output directory `.`. Keep `styles.css` and `js/` alongside `index.html`.

## Authentication and profiles

The default adapter is explicitly **local demo mode**:

- Sign up with a student ID/email and a throwaway password; sign in again on the same browser. Demo accounts store a salted Web Crypto PBKDF2 password verifier, never a plaintext password.
- Guest mode works immediately. Without Firebase configuration, **Continue with Google / Gmail** enters a clearly labeled Guest profile; it does not simulate Google authentication or ask for Google credentials.
- Remember-me stores the session in localStorage. Otherwise the session uses sessionStorage and ends when its tab/session closes. Log out to switch profiles. Guest data uses a shared Guest profile on that browser.
- Plans are scoped to `semstack_user_<id>_data`. Browser demo profiles are a convenience, not production access control. Anyone with browser access can inspect stored data. There is no cloud data sync.

To enable real Firebase authentication, edit the public client configuration in `js/config.js`:

```js
window.SEMSTACK_CONFIG = {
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
```

Enable Email/Password and Google providers in Firebase Console and authorize your host domain. In configured mode, credentials require email, and Google uses the official Firebase popup flow. Actual provider errors stay errors; they never silently downgrade to a demo account. Guest remains an explicit option. This flow is implemented but has not been verified against a live Firebase project because no project configuration was supplied.

See [Firebase Google authentication](https://firebase.google.com/docs/auth/web/google-signin) and [session persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence). `js/auth.js` is the adapter boundary for a future Supabase provider. Never put service-account keys or OAuth client secrets in this static application. Adding cloud storage later also requires server-side authorization/security rules.

## Import a curriculum

1. Choose a program, then **Import curriculum from PDF**, or use **Add program**.
2. Select a searchable PDF (up to 20 MB / 150 pages), add rows manually, or paste extracted table text.
3. Review the staging table: semester, course code, name, credits, and Theory/Lab. Fix missing credits, remove duplicate rows and check ambiguous course types.
4. Enter/confirm the regulation, check the review confirmation, and choose **Save to Stream**. That program becomes active immediately, with /100 theory mode and zero entered marks.
5. Export curriculum JSON for reuse or review in the repository. Profile backups separately include marks, preferences and notes.

Saving replaces the selected program's curriculum and marks **only in your current profile**. To extend a partial curriculum, use **Grading & data → Edit current courses manually** and include the existing rows. Export a backup first if preserving marks matters. Only loaded semesters participate in CGPA projections; importing two semesters does not imply a complete degree.

[PDF.js](https://github.com/mozilla/pdf.js) reads positioned text cells locally. The parser recognizes ordinal, Roman and numeric semester headings, course codes and trailing credit/L-T-P-C columns. Extraction is heuristic: all rows must be reviewed. Image-only/scanned PDFs need OCR elsewhere or manual entry; DOCX must be exported to PDF first. Cancel and CDN/network failures leave staged data unsaved. The source document is never uploaded by SemStack.

## Data schema and migration

`js/curricula.js` exposes `streams()` with this extensible shape:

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

The first new profile copies a valid original `semstack_planner_v1` (or older `mahe_dubai_cse_planner_v1`) save, once. Its source is preserved, existing v2 profile data wins, and other new profiles start fresh. `semstack_v1_migrated_to` records that one-time migration. Old JSON backups can also be restored through **Grading & data**. All new persistent/session keys use `semstack_`.

Storage is origin-specific. Export before changing browsers, domains, or from local files to a hosted site. Backups contain personal marks and notes; keep them private. Corrupt profile saves are not silently overwritten.

## Source and checks

- `index.html`, `styles.css`: single-page shell and responsive glass UI.
- `js/curricula.js`: supplied CSE data and program templates.
- `js/planner.js`: pure marks, GPA and reverse-solver math.
- `js/auth.js`, `js/config.js`: local/Firebase authentication adapter and public configuration.
- `js/pdf-import.js`: PDF.js extraction and review-oriented parser.
- `js/app.js`: profile state, UI, import staging and persistence.

Run calculation and parser regression checks with Node.js:

```sh
node --test tests/core.test.cjs
```

Browser verification covers signup/login, profile isolation and persistence, migration, /100 math, inline solver edits, manual activation, a generated curriculum PDF through the real PDF.js CDN, JSON backup flows, mobile/desktop layouts and keyboard interaction. Local screenshots and review reports are excluded from git.

Independent academic planning aid; verify regulations, curriculum credits, grading and final results with MAHE Dubai.
