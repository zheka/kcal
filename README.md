# kcal

A personal nutrition tracker: compose each meal from foods while a chart shows how it moves
the day towards its goals (kcal, protein, …), then save it. Offline-first PWA; all data stays
on the device (IndexedDB).

Live: https://zheka.github.io/kcal/

See [docs/design.md](docs/design.md) for the design and decisions, and
[docs/barcodes.md](docs/barcodes.md) for the open discussion of barcodes and packs,
[docs/ai.md](docs/ai.md) for how a model is asked (tasks, providers, keys, retries), and
[docs/lab.md](docs/lab.md) for the AI experiment in the lab;
[docs/gemini-and-drive.md](docs/gemini-and-drive.md) has the plan to move the AI out of the app,
and [docs/drive-backup.md](docs/drive-backup.md) the backup to a Google Drive file.

## Development

Requires Node 26 (see `.nvmrc`).

```bash
npm install
npm run dev        # dev server at http://localhost:5280/kcal/, in a Pixel 8a frame (?full: full width);
                   # the lab at http://localhost:5280/kcal/lab/
npm test           # unit and UI tests (Vitest, jsdom)
npm run e2e        # layout tests in Chromium at Pixel 8a size (Playwright; builds and serves the app)
npm run lint       # ESLint
npm run format     # Prettier
npm run typecheck  # TypeScript
npm run build      # type-check + production build into dist/ (the lab into dist/lab/)
npm run preview    # serve dist/ at http://localhost:4280/kcal/ (offline mode, updates)
```

## Layout

```
src/
  config.ts       what the app tracks: nutrients, g and ml
  core/           pure logic: no DOM, storage or Preact
    types.ts        the stored data of 0.3 (docs/storage.md): foods, meals, goals, preferences
    validate.ts     the checks of the stored data: shapes, kept units, parents
    canonical.ts    canonical order and JSON: the same data always gives the same file
    version.ts      format versions: compatible, older, newer
    nutrition.ts    the in-memory food table (derived, exact quantities), meal and day totals
    decimal.ts      rounding stored numbers to 3 decimals, exact thousandths
    goals.ts        goals at least and at most, and how a day meets them
    foods.ts        picking foods, chip order, scan matches
    meals.ts        meal times (UTC, minute edits), macro split
    foodDraft.ts    the food form's draft: read into a food, errors and warnings
    sharedFood.ts   a food shared as JSON (docs/share-target.md): a food form's draft
    checks.ts       the checks of a food's values, the same everywhere
    mealDraft.ts    the meal composer's draft: rows, new foods and added units
    merge.ts        the 3-way merge after a conflict
    text.ts         cleaning names
    time.ts         UTC timestamps and local dates and minutes
    format.ts       reading typed numbers, formatting amounts
  data/
    store.ts        the IndexedDB database `kcal`: read, apply, import, export, reset
    settings.ts     device settings (the database `kcal-settings`): the Gemini keys
    backup.ts       the backup file: versioned, strict import
    openFoodFacts.ts  barcode lookups
    inbox.ts        the share inbox (the database `kcal-share`): the worker adds, the app takes
  ui/             Preact components: screens, forms, the app shell
    router.ts       hash routes, back navigation
    snapshot.ts     how a screen reads its data
    save.tsx        the save of each form: conflicts and failures
  pwa.ts          service worker registration
  sw.ts           the service worker: offline cache, the share target's POST
  share.tsx       a share on start: a food opens the new food form, anything else a popup
  lab/            AI experiments, apart from the app (see Lab below)
  **/*.test.ts(x) tests next to the code they test (run in Europe/Berlin time)
```

On a desktop browser, `npm run dev` shows the app inside a frame the size of the target phone,
a Pixel 8a (412 × 915 CSS px): an iframe, so media queries, `dvh` and sticky bars behave as on
the phone. The frame scales down to fit short windows without changing the app's layout, and
the address bar follows the screen shown in it. Add `?full` to the address (or use the
"Full width" link under the frame) for full width; a "Phone frame" link in the corner leads back.
The frame is development-only (`src/dev/phoneFrame.ts`) and not part of the production build.

## Stack

- **Preact** + **@preact/signals** for the UI, JSX compiled by Vite (no Babel).
- **Vite** builds a static site; **vite-plugin-pwa** (Workbox) generates the service worker,
  which precaches the whole app, so it works offline. App icons (favicon, 64/192/512 px,
  maskable 512 px, Apple touch 180 px) are generated from `public/icon.svg` at build time.
  The icon itself, a hedgehog hugged by a croissant, is drawn by `scripts/make-icon.py`
  (`python3 scripts/make-icon.py public/icon.svg`); its content stays inside the maskable safe
  zone. The PNG names end in a hash of `icon.svg`: Android rebuilds an installed app's icon
  only when the manifest changes, so a redrawn icon must change the file names.
- **Vitest** with jsdom and Testing Library for unit and UI tests.
- **Playwright** (Chromium) for end-to-end tests of the built app at Pixel 8a size, in the
  dark theme, one test at a time: layout checks jsdom can't do (nothing wider than the screen, headers, buttons and
  form fields on screen), plus a few flows. No screenshot comparisons. The first run needs a
  browser: `npx playwright install chromium`. CI runs them in Playwright's Docker image, whose
  tag must match the exactly pinned `@playwright/test` version.

Runtime libraries are bundled into the app and cached with it; nothing is loaded from a CDN.
The app's font is Roboto (`@fontsource-variable/roboto`, SIL Open Font License), the Pixel's
own font, shipped with the app so text has the same width on the phone, in `npm run dev` and in
the layout tests; only its Latin file (43 KB) is cached for offline use.

## Open Food Facts

Scanning a barcode (the button in the food search of a meal or recipe, in the Library's
search, and in a new product's name field) finds a product you have by its barcode; otherwise it looks the barcode up on
[Open Food Facts](https://world.openfoodfacts.org), the free open food database, to fill in a
new product's name and macros. Only the barcode is sent;
nothing else leaves the device. Scanning uses the browser's built-in barcode reader (Chrome on
Android), so the button only appears where the browser has one.

## Installing on a phone

kcal is a PWA: open https://zheka.github.io/kcal/ in Chrome and choose **⋮ → Add to Home screen
→ Install**. It then opens full-screen and works offline; the data stays on the device. A new
version downloads in the background and takes over on the next launch, or right away from the
menu: **App version** shows the build (its commit and date), and a tap checks for an update or installs
one that is ready.

## Lab

AI experiments run on real devices at https://zheka.github.io/kcal/lab/, one at a time, apart
from the app:

```
lab/index.html    the lab's page: loads the experiment running now, or src/lab/none/
src/lab/
  none/           "No experiment running", and clearing what earlier ones left
  storage/        openLab(id): an experiment's own IndexedDB database, kcal-lab-<id>, with
                  one data object, files (photos), secrets (never downloaded) and logs (the
                  download); clearLab(): deletes every kcal-lab-* database
  ai/             (src/ai/) model requests and replies, provider-neutral (model.ts,
                  provider.ts), and Gemini (gemini/: its wire, plan and keys), see
                  docs/ai.md; shrinking photos to send
  meal/           the meal request with prompt v6: settings, prompt, schema, the forgiving
                  reader, processing (totals, questions) and the text view; pure, also run by
                  scripts/meal.ts (one meal from the command line) and scripts/meal-bench.ts,
                  see docs/lab-meal-prompt.md
  composer/       running now: the meal composer (photos, text and barcodes → a meal of
                  dishes and products by prompt v6, its questions answered on the phone),
                  see docs/lab.md
  <experiment>/   one experiment: its page (main.tsx), UI, settings and logic
```

Each experiment is a page of its own: it uses what it needs from `storage/` and draws its own
settings, Download and Clear. To run another one, point `lab/index.html` at its `main.tsx`
(or at `none/` when nothing runs).

- **Its own build** (`vite.lab.config.ts`, after the app's), so nothing of the lab reaches the
  app's bundle or its service worker. The app's service worker leaves `/kcal/lab/` to the
  network, also typed as `/kcal/lab` (the navigation route's denylist in `src/sw.ts`). The lab
  has no service worker: it needs a connection. A phone with an older app version shows the
  app there until the app has updated (open it, close it fully, open it again).
- **Read-only access to the app's data.** ESLint keeps them apart: the app never imports the
  lab, and the lab never imports the app's state or the functions that write its data.
- **Not linked from the app** and not indexed (`noindex`): it's opened by its address.

## Dependencies

CI runs `npm audit --omit=dev`, which covers everything that ships. For the build tooling,
`overrides` in `package.json` force a patched `glob` (pulled in by `workbox-build`); drop it
once Workbox depends on a fixed version itself.

## Deployment

GitHub Actions (`.github/workflows/deploy.yml`) checks formatting, lints, tests, builds and
runs the end-to-end tests on every PR, and deploys `dist/` to GitHub Pages on every push to
`main` once both pass.

GitHub Pages serves all of `zheka.github.io`'s projects from one browser origin, so they share
`localStorage`, IndexedDB and their quota. The rules for using them are in
[zheka.github.io/SHARED-ORIGIN.md](https://github.com/zheka/zheka.github.io/blob/main/SHARED-ORIGIN.md):
every key and database kcal keeps is named `kcal` or starts with `kcal-` (the service worker's
cache is named by Workbox after its scope, `/kcal/`), and kcal never clears anything else.
