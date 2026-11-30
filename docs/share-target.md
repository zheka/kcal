# Receiving shares from other apps

The plan for making the installed app a target in Android's share sheet: a photo from Photos,
text or a link from Chrome, a file from Files.

Status (2026-11-30): **a food shared as JSON** (the report-food-values skill,
[gemini/report-food-values/SKILL.md](../gemini/report-food-values/SKILL.md)) opens a food form with
it, unsaved: a new food, or one already in the library. Anything else gets a popup that says
sharing failed. Not yet tried on the phone.

## How receiving a share works

1. **Share sheet.** The installed app is a WebAPK, an Android app Chrome builds from our
   manifest. Its `share_target` entry becomes an intent filter, so the app is listed when another
   app shares. Android shows the target only after Chrome rebuilds the WebAPK with that entry
   (on its own schedule, up to about a day; reinstalling the app forces it).
2. **The POST.** Picking the app makes Chrome **navigate** the app's window to
   `/kcal/share` with a `multipart/form-data` body: `title`, `text` and `url` as fields, files
   as file parts. An open app window navigates away from where it was: the page unloads.
3. **The service worker answers it.** A navigation to a URL in the worker's scope (`/kcal/`) goes
   to that worker's `fetch` event before the network, even with no app page open. Our route for
   `POST /kcal/share` reads the form, stores it in the inbox (below), and only after the write
   has finished answers `303 See Other` to `/kcal/#/`.
4. **The app starts as usual.** The 303 turns the POST into a plain GET, so the address and the
   history are those of a normal launch: a reload doesn't send the share again, Back doesn't
   land on it. `share.ts` takes the inbox and shows what came.

**No shared data in URLs.** The redirect carries nothing, not even an id: the app finds a share
by looking in the inbox on every start.

**`/kcal/share` exists only in the service worker.** It is not a deployed file: on github.io a
GET gives 404, a POST 405. Shared data never leaves the phone.

**When the POST reaches GitHub.** With no active worker that has the share route, the request
falls through to the network: the window shows GitHub's bare "405 Not Allowed" page and the share
is lost (offline: Chrome's offline page). Nothing on either side can recover it; reopening the
app and sharing again works once the worker has the route. It happens when:

- there is no worker (site data cleared; the app installed and the worker not active yet);
- the active worker is an **old one without the route**. A new worker waits for the next launch
  (`registerType: 'prompt'`), but Chrome may rebuild the WebAPK from the manifest on the server
  meanwhile, so the share sheet can offer the app before the worker can answer.

**The rule:** a change to `share_target` that needs new worker code ships the worker code first
and changes the manifest in a later version.

## The inbox

The inbox design is in [storage.md](storage.md#the-inbox): a database of its own,
`kcal-share`; writers only add; the app takes all shares in one transaction, and only when the
stored data is ready. The name fits the shared origin (zheka.github.io's `SHARED-ORIGIN.md`)
and must not start with `kcal-lab-`: the lab's "Clear all lab data" deletes every database
with that prefix.

## What is built

The debugging build was skipped: the first build already does something useful.

- **`vite.config.ts`**: the manifest's `share_target` (`POST` to `/kcal/share`, multipart,
  `title`, `text`, `url`, `files` accepting `*/*`); vite-plugin-pwa in `injectManifest` mode with
  our own `src/sw.ts`. `manifest.webmanifest` is not in `globPatterns`: the plugin adds it, and
  listed twice (with two revisions) it makes Workbox throw, so the worker never starts.
- **`src/sw.ts`**: the precache, the navigation route to `index.html` (not `/kcal/lab/`), the
  `SKIP_WAITING` listener, and the share route: it stores `{ at, title, text, url, files }` in
  the inbox and answers 303 to `/kcal/#/`.
- **`tsconfig.sw.json`** for `src/sw.ts` alone (`lib: ["ES2023", "WebWorker"]`), excluded from
  `tsconfig.json`; `typecheck` runs it too. The `DOM` and `WebWorker` libs declare the same
  globals with different types (`self` is `Window` in one, `WorkerGlobalScope` in the other):
  together they either fail or, with `skipLibCheck`, leave `self` a `Window`.
  `/// <reference lib="webworker" />` in `sw.ts` would instead apply to the whole program,
  letting the app's code use worker globals unnoticed.
- **`src/data/inbox.ts`**: `addShare` (the worker) and `takeShares` (the app).
- **`src/share.tsx`**: after `start()` it takes the inbox and opens the newest share. The text is
  the `text` field, else the first file's text (a `.json` from Files), else the title.
- **Tests**: the reader of a shared food, the inbox, a share in the app (jsdom); in `pwa.spec.ts`
  with the real worker, a navigation POST with a `.json` file opens the form filled in, and a
  reload doesn't take it again.

### A shared food

The JSON is the whole text, or its first ` ``` ` block: the skill's answer is a summary to read,
then the block. [src/core/sharedFood.ts](../src/core/sharedFood.ts) reads it:

- **Keys** it doesn't know are ignored. Each value is a number 0 or more; the basis is an amount
  and `g` or `ml`. Anything else is not a food.
- **The name:** `generic_name_ru name (brand)` for a fixed name, `name_ru (brand)` otherwise.
- **Values per 100 of the base,** the first that exists:
  - kcal: `calories_kcal`, `energy_kj` / 4.184, from the macros (4·protein + 4·carbs + 9·fat +
    2·fiber, fiber 0 if not given);
  - carbs: `carbs_g`, `carbs_and_fiber_g` − `fiber_g` (fiber more than that: not a food),
    `carbs_and_fiber_g`;
  - salt: `salt_g`, `sodium_mg` × 2.5 / 1000;
  - water, for `hydration: true`: the amount less protein, fat, carbs, fiber and salt.
- **Units** from `units` (`name_en`, `size`); the barcode, if digits.
- **The checks of every food** ([src/core/checks.ts](../src/core/checks.ts)): no kcal, or more
  than 110 g per 100 g, is not a food. The warnings (kcal against the macros, salt) show in the
  form.

`source`, `reference`, `reference_id` and `notes` are not kept: a food has no fields for them yet.

**A food already in the library:** the foods with the barcode, else those with the same name, are
offered in a popup, with **New food**. A food picked opens its form with the shared values; it
keeps its name, units and barcodes, and its values the share doesn't give (if the base is the
same); units of a new name and the barcode are added.

**Landing.** The 303 lands on `#/` (today), and `share.tsx` then opens `#/new-food` (or the
food's form): Back from
the form goes to today. Later a meal share opens `#/new-meal` (today's) the same way; the worker
never picks the screen.

## Next: a shared meal

Planned (2026-11-30), not built. The skill is
[gemini/report-food/SKILL.md](../gemini/report-food/SKILL.md); report-food-values stays beside
it for now.

**One format, and the skill doesn't decide what it is for.** The answer is always
`{"foods":[…]}`. Each food is the record above, plus `dish_ru` (the dish it belongs to,
optional) and `total_amount` (how much was eaten, in its `basis_unit`). The skill gives an
amount when it sees or reads one: a served dish, a whole pack or item, "I ate…" in a text; not
for a label alone, or a text that only asks to save a food. The bare food record, the old
skill's answer, is no longer read.

**What was shared decides the screen:**

- **Several foods: a meal.** A new meal (now) opens in the meal editor. Its rows are the foods
  in their order, each with `total_amount` in the base unit (none: the amount is empty). Each
  food is New food or My food (a library food the share matches, opened and filled in with the
  shared values), held in the meal's draft and saved with the meal (Save (+N)), as foods edited
  from a meal are now. `dish_ru` is read but not stored until dishes exist.
- **One food: the food form,** as now (new, or a library match), with or without an amount.
  If you meant it as a meal, **Eat** takes you there (below).

**To try if the routing guesses wrong:** `eaten_amount` instead of `total_amount`, given only
when the food was eaten or served (a plate, "I ate…", "drank a can of this"), never for a pack
merely seen; the pack's size goes in `units`. Then one food with an amount opens a meal, one
without opens the food form, and Eat starts at 1 × the first unit. Decided from experiments.

**Eat in the food form.** A button that opens a new meal (now) with this food as its one row:

- the amount is the shared `total_amount`, else empty for you to type;
- the food goes as the form has it: unchanged, it is a plain row. As a draft (a new food, or
  a library food with edits), it moves into the meal's draft as a food the meal makes or
  changes, shown as "new" or "changed" and saved with the meal, the way the meal editor already
  holds food edits;
- the food form is replaced: Back from the meal goes where Back from the form would have gone;
- it is on every food form, not only a shared one: "eat this" from the library is the same act.

It makes the one-food guess cheap to get wrong: a food form when you meant a meal costs one
tap, and a meal when you meant a food would cost more (delete the meal, find the food).

## Later: what was shared decides the form

This section uses the 0.2 names (products, `validate.ts`, the 0.2 forms). Rewrite it when the
0.3 forms exist.

The worker stays dumb: it stores `{ at, title, text, url, files: Blob[] }` and redirects; it
can't reach the app's code, and it is the slowest part to update. `share.ts` classifies a
share (plain code, tested in jsdom) and routes it:

| Shared                           | Recognized by                | Goes to                                                                                                        |
| -------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Kcal JSON with products or meals | parses, passes `validate.ts` | the import (the next step): a product form for one product, the meal composer for one meal, a list for several |
| an Open Food Facts link          | the URL's pattern, a barcode | the product form with that barcode (`ProductRequest.barcode`: looked up, as after a scan)                      |
| a photo                          | `image/*`                    | the AI screen ([dishes-and-ai.md](dishes-and-ai.md)): a meal by default, a product for a label                 |
| other text or a link             | the rest                     | the AI screen as text; until then the popup says it can't be used                                              |

**Prefilling uses what the forms have** ([src/ui/drafts.ts](../src/ui/drafts.ts)):

- the product form: `requestProduct({ data, product })` with the parsed product, then the new
  product's route; it opens on that product, unsaved;
- the meal composer: a `PendingDraft` (rows, pending products for foods not in the library) kept
  with `keepDraft` under the new meal's key, then its route; the composer reopens it as if left
  and come back.

Either way a share lands as an **unsaved form**: nothing is stored until Save. The inbox record
is deleted when the app takes it (storage.md).

## Open

- **A form open when a share comes is lost.** Drafts live in memory and a share reloads the
  page. Acceptable for now. Options: accept it (sharing is mostly from the day
  screen); keep drafts in `sessionStorage`, which also survives Android killing the app in the
  background, and keeps a taken share over a reload (preferred); `launch_handler`
  `focus-existing` with `launchQueue`, which avoids the reload but probably doesn't deliver a
  POST's body on Android (to check first).
- **A share while a form is open**, once drafts survive: ask to replace it, or open a form of its
  own.
