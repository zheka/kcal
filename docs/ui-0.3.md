# The 0.3 UI: the port

This document is the plan for the screens on the 0.3 data model ([storage.md](storage.md)).
Status (2026-11-28): **agreed**. Built: the data layer (step 1, but `inbox.ts`), the app
shell (step 2) and the screens (step 3).

**Scope: a plain port.** The screens of today stay, with their behaviour. A screen changes only
where the 0.3 model makes it change. Each change is minimal first; improvements come after
the port (Later). Dishes ([dishes-and-ai.md](dishes-and-ai.md)) come after the port too.

## How a screen gets its data (agreed)

- **A snapshot for each screen.** A screen calls `useSnapshot(query)`, and shows a function of
  its snapshot. Values from the snapshot (units, food table, totals) are functions in
  `src/core`, calculated once for each snapshot. Signals keep only UI state (the router,
  drafts), not data.
- **A screen reads when it opens**, and holds its snapshot. The day screen reads its day. The
  meal composer reads the last 30 days (recent foods, last amounts) and its meal by id. If its
  meal's day (the other meals, for the chart) starts earlier, it reads again from the start of
  that day. A new meal knows its day from the route. If its meal is not stored, the composer
  says that the meal is gone, and has nothing to save.
- **A screen reads again when the page becomes visible** (`visibilitychange`): an app resumed
  the next day shows what other windows wrote. A form reads again too, but keeps its `old` and
  its draft: only what it shows around the draft changes, and Save gives `conflict` if the
  data changed. A screen that stays after a save calls `reload`.
- **`useSnapshot(query): { snapshot?, failure?, reload() }`** keeps the last snapshot while it
  reads again (also for a new query), so a screen does not flash. It ignores a read that ends
  after a newer one, or after the screen closes. On `newer`, `unavailable` or `damaged`, `App`
  shows its full screen (Decisions). On another failure, the screen shows the message and
  "Try again" (`reload`).
- **The first read** of a screen shows nothing until it ends (some milliseconds). No spinner.
- **A form** copies `old` from its snapshot, and keeps the draft in memory
  (`src/ui/drafts.ts`) until Save, or until the form closes. Save sends `apply(old, draft)`.
- **A food for a meal** (a new one from the composer's search or scan; any food of the meal,
  by tapping its name): the food form says **Done** in place of Save, and has no Delete or
  Undelete. Done does not save: it hands the food back to the meal's draft, which adds a row
  for a food that the meal does not have. The meal saves it with the meal, if a row uses it:
  a new food, or a stored one that it changed ("Save (+2)": one count, so the button stays on one line; each food's line says new or changed). A stored food handed back as it is stored is not changed. Leaving the
  meal drops its changes. A stored food's form for a meal is at its own path; opened from the
  library, a draft left there for a meal is dropped.
  - Why: a meal is where a wrong value or a missing unit shows; one form edits a food, so the
    composer has no unit form of its own (a unit is added in the food form). Saved with the
    meal, as new foods are: a shared meal brings new and changed foods at once.
- **A food's Eat** (the food form, not for a meal; next to Save): a new meal now, in place of
  the food form, with a row for the food at its last amount. A new food, or a stored one that
  the form changed, goes into the meal as from Done: saved with the meal. A stored food as it
  is stored goes at once (nothing to save: its warnings do not stop it).
- **A saved meal goes to its day:** back, and the screen it lands on is the meal's day, in place
  of where the composer was opened from (Eat again on another day's meal, a food's Eat).
- **One save helper** for all forms: it waits for `apply`, then goes back on `ok`, opens the
  conflict screen on `conflict`, and shows the message on another failure (`storage`,
  `unexpected`: the form keeps its draft).
- **Why:** one source of truth (the database), no cache to keep fresh, and the cost of a read
  stays the same as the data grows. The port changes each screen for the model, so the change
  of data access costs little more. `src/state/store.ts` and `src/core/change.ts` go.

## Routes (agreed)

- **The URL names a screen of a resource**: a stored one (a day, a meal, a food), or a new
  one. No URL parameters. How a form starts (the ingredient of a quick button, a scanned
  barcode, the text of a search, a meal to go back to) is its draft, in memory
  (`src/ui/drafts.ts`). A reload thus starts the form from its data only, as it loses its
  draft.
- **The router knows nothing about ids:** an id is one path segment, encoded
  (`encodeURIComponent`), and no fixed word is where an id can be.
- **The hash stays** (`/kcal/#/meal/<id>`): GitHub Pages has no fallback for an unknown path.

| Route              | Screen                                                                  |
| ------------------ | ----------------------------------------------------------------------- |
| `/`                | today                                                                   |
| `/day/<date>`      | a day                                                                   |
| `/new-meal`        | a new meal, today                                                       |
| `/new-meal/<date>` | a new meal on that day (a quick button or a food's Eat fills its draft) |
| `/meal/<id>`       | a meal                                                                  |
| `/meal/<id>/again` | a new meal, a copy of that meal ("Eat again")                           |
| `/library`         | the foods                                                               |
| `/new-food`        | a new food                                                              |
| `/food/<id>`       | a food                                                                  |
| `/goals`           | the goals                                                               |
| `/settings`        | the settings                                                            |
| `/menu`            | the menu                                                                |

- **The menu is a chooser, not a step:** an item opens its screen in place of the menu, so
  Close and back on it return to where the menu was opened from (today → menu → settings →
  Close → today). A screen opened from that one (a food of the library) closes to it.

## Decisions (agreed)

- **Events that must not occur** (a conflict, a failure of the store) show one full screen
  (`NoticeScreen`): a title, a short text, buttons. Not a line in the form: they do not
  clutter the screens. Popups are only for choices in normal use (the scan popups).
  - Why: the user almost never sees these events; one look for all of them is clear.
- **Conflicts:** the save helper reads again with the form's query, which names its meal by
  id: thus, the new snapshot has the meal on any day. It merges the draft with that snapshot,
  and shows the full screen "Changed in another window", with one button: **Merge and
  continue editing**. The form then shows again from the merge, with the new snapshot as
  `old`; the user checks it and saves again. One screen for all entities of the save.
- **The merge** (`src/core/merge.ts`) uses three states of each entity: `old` (as the form
  opened it), mine (the draft), theirs (the new snapshot).
  - A field that only theirs changed takes their value. A field that mine changed keeps mine
    (also if theirs changed it).
  - A list with ids (the units of a food) merges by id, each unit by these rules. A unit that
    only theirs has comes at the end. Nothing is removed: a unit stays. If both windows added
    the same unit, the user sees two units, and can delete one.
  - A list without ids (ingredients, barcodes, quick buttons) is one field.
  - A delete is the field `deleted_at`. A meal that is not in the new snapshot (an import or a
    reset in another window) is gone: the composer says so.
  - Why: the user sees each change of the other window before the save, and no merge happens
    without them.
- **Failures:** on the first `newer` or `unavailable`, `App` shows a full screen: "Update
  app", or the message and "Try again". Both reload the page. On `damaged`, a full screen says
  that the data is damaged, with "Download for rescue" (rescue export: a rescue file, never a
  backup), "Import a backup", "Delete all data" (reset) and "Try again". It does not list the
  problems: the user cannot fix them. A failure of the settings shows only on the screen that
  needs the setting.
- **Names:** the forms trim names and labels, and warn about an empty name or one that
  repeats. The store takes any string.
- **Pickers** show the base unit first, then the named units in their order.
- **Goals in the chart:** a line at the minimum and a line at the maximum, if given. No band,
  no red, no part that shows what remains. Above each bar, under its name: its goal in one
  line of numbers without units (`≥ 120`, `≤ 2000`, `150–250`; empty without a goal). Under
  the bar: the day's number, and in the composer what this meal adds (`+ 20`). Screen readers hear the
  units, and "no goal".
- **Bar heights:** bars of the same unit share a scale (protein, fat, carbs); kcal, fiber,
  salt and water have their own. A scale's full height is the largest, among its nutrients,
  of the day's total, the largest goal × 1.15 (its line stands clear of the top) and a least
  height (kcal 2000, protein, fat and carbs 100 g, fiber 50 g, salt 20 g, water 2000 ml). A day
  above it grows the bar.
- **Values not given** count as 0 in totals, as in 0.2. No marker.
- **Fiber** is a nutrient on each screen that shows nutrients.
- **An ingredient row in the composer:** the food's name in a frame, as the amount and unit
  are (tapping opens the food, above); under them, one small line with `new` or `changed`
  (a food that the meal saves) and the food's values as a meal row shows them (each in its
  bar's colour, the nutrients with goals): `new · 45 kcal · 8.8 g`. No "This meal" line: the
  chart's bright part and `+` numbers are the meal. No macro split under the chart, here or
  on the day.

### The food form (was the product form)

- **Base:** a `g | ml` switch, with one set of values. The switch changes the label of the
  values, not the numbers: a note says "the values stay as typed". The units change their
  base with it.
- **Values:** per an amount of the base: "Per [100] g". No unit selector: a value per a unit
  is typed per its size in the base. On save, the form changes them to per 100, rounded to 3
  decimals at most.
- **Units:** one row for each live unit, in their order: `1 [name] = [size] g`, and × to
  delete it. Then **＋ Add unit**. Then each deleted unit as a line of text, not editable:
  "(deleted) slice · 30 g".
  - The row shows the base of the food as text: it changes with the g | ml switch.
  - × on a stored unit sets `deleted_at`: the unit goes to the deleted lines. × on a unit that
    this draft added removes it. × works also on a unit that meals use: they show "(deleted)
    slice".
  - The size must be more than 0: the form does not save without it. A name `g` or `ml` (any
    case), or one that repeats among the live units, gets a warning, as other names do.
  - An empty name is normal (a unit with no word: "1 banana"), with no warning. The lists show
    it as a grey `piece`, and the name box has `piece` as its placeholder.
- **Barcodes** show as small links to Open Food Facts (`4006040007017 ↗`), each with × to
  detach it. They come only from a scan (below). Each food form has the scan button.
- **No recipes:** `RecipeForm` goes, and the recipe parts of the picker and the ingredient
  editor go.

### Scans

- **A barcode can be on more than one food**, and a food can have more than one barcode (one
  for each pack). The app does not keep the data of Open Food Facts: it asks when it needs it.
- **All data of a food comes from one source.** A fill from a barcode replaces the name, the
  base and each value; a value that Open Food Facts does not give is empty.
- **No data, no barcode.** If Open Food Facts cannot be reached, or does not know the code, the
  scan fails with a message, and attaches nothing. It can still open a food that has the
  barcode.
- **A scan in a search** (the meal composer, the library) finds the foods that have the
  barcode. In the meal composer, a food that it finds goes into the meal; in the library, it
  opens.
  - none: a new food form, filled from Open Food Facts, with the barcode (from the composer:
    the new food goes into the meal on Done, as today);
  - one live food: that food, without a question;
  - else (more than one, or only deleted foods): a popup with the foods, live first, to
    choose one.
- **A scan in a new, empty food form** does not ask:
  - no food has the barcode: the form is filled, and the barcode is attached;
  - one live food has it: the app drops this form and goes to that food (from a meal: the food
    goes into the meal);
  - else (more than one, or only deleted foods): the popup of a search scan, to choose one.
- **A scan in a food form with data** opens a popup:
  - **Fill this food from it:** attach the barcode, and fill the form from Open Food Facts;
  - each food that has the barcode: drop this form and open that food (from a meal: the food
    goes into the meal);
  - **Ignore:** drop the barcode; nothing changes.

### Deleted records

- **Deleted meals are not shown**, and are not counted: as if they were gone at once. Nothing
  refers to a meal, so this is safe. There is no undelete of meals.
- **Deleted foods and units are shown**, as "(deleted) nutella": in meals, in the library, in
  each search, picker, unit selector and scan match. Each list shows them after the live
  entries. A meal counts them as usual.
- **The editor** of a deleted food offers **Undelete**, with two taps.
- **A quick button** shows its own label, also when its food is deleted. The meal that it opens
  shows "(deleted) water".

## Screens

| Screen        | What changes                                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------------------------------- |
| App shell     | `useSnapshot`; the full screens of failures and of a conflict; the routes                                             |
| Day           | reads its day; goal lines; quick buttons from `preferences`                                                           |
| Meal composer | reads from 30 days ago; ingredients `{food_id, unit_id?, amount}`; new and changed foods in one `apply` with the meal |
| Food form     | as above                                                                                                              |
| Library       | foods only                                                                                                            |
| Goals         | at least and at most for each nutrient; no history                                                                    |
| Settings      | export and import of the 0.3 backup; reset                                                                            |

## Later (after the port)

- Totals that are not complete (a food without `fiber_g`) show `≥ 12 g`.
- A better goal chart: the band between minimum and maximum, red over the maximum.
- After a merge, the form highlights the fields that the other window changed.
- Undelete a unit in the food form (a second tap on its deleted line).
- A store of Open Food Facts data, by barcode: an added store, so no move.
- **Alcohol** (built 2026-12-01, [food-data.md](food-data.md)): `alcohol_g` in `Nutrients`,
  last everywhere; the food form takes % vol for a food of ml. Its chart bar always shows
  (own scale, at least 50 g), to see how that works before the setting below.
- **Which bars show** (built 2026-12-01, format 0.3.3): on the goals screen, each nutrient's
  name is a switch for its chart bar (its colour: shown; muted: hidden), stored in
  `Preferences.hidden_nutrients`, apart from the goals; Save writes the preferences only when a
  switch changed. It decides only the chart's bars (with their `+` numbers); meal rows follow
  the goals. A nutrient with a goal can be hidden. Hidden bars do not size the scales. All
  hidden: no chart, not even the meal being composed. Default: none hidden (data without the
  field too). Hidden nutrients are still stored, counted and in the food form.

## Order of work

All on the branch `idb-store`, in one port. The files keep their names: the 0.3 code replaces
the 0.2 code in place. Between commits, the branch can be partly broken (the store is new, the
screens are not yet). It goes to `main` only when the app works again.

1. The data layer, with tests: the 0.3 types and checks in `src/core`, `src/data/store.ts`,
   `settings.ts`, `inbox.ts`, and the 0.3 backup in `src/data/backup.ts`.
2. The app shell: `useSnapshot`, the save helper, the failure screens, the conflict screen, the
   routes. The store first gets `MealQuery` (`ids`).
3. The screens.
4. Remove what is left of 0.2: `src/state/store.ts`, `src/core/change.ts`,
   `src/data/storage.ts`, `src/data/db.ts`, the 0.2 parts of `src/core/validate.ts`.
5. Move the data of the phone ([convert.md](convert.md)).
