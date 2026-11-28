# The 0.3 UI: the port

This document is the plan for the screens on the 0.3 data model ([storage.md](storage.md)).
Status (2026-11-28): **under discussion, nothing built.**

**Scope: a plain port.** The screens of today stay, with their behaviour. A screen changes only
where the 0.3 model makes it change. Each change is minimal first; improvements come after
the port (Later). Dishes ([dishes-and-ai.md](dishes-and-ai.md)) come after the port too.

## How a screen gets its data (agreed)

- **A snapshot for each screen.** A screen calls `useSnapshot(range)`, and shows a function of
  its snapshot. Values from the snapshot (units, food table, totals) are functions in
  `src/core`, calculated once for each snapshot. Signals keep only UI state (the router,
  drafts), not data.
- **`useSnapshot`** keeps the last snapshot while it reads again, so a screen does not flash.
  It ignores a read that ends after a newer one, or after the screen closes.
- **The first read** of a screen shows nothing until it ends (some milliseconds). No spinner.
- **One save helper** for all forms: it waits for `apply`, then goes back on `ok`, opens the
  conflict popup on `conflict`, and shows the message on another failure.
- **Why:** one source of truth (the database), no cache to keep fresh, and the cost of a read
  stays the same as the data grows. The port changes each screen for the model, so the change
  of data access costs little more. `src/state/store.ts` and `src/core/change.ts` go.

## Decisions (agreed)

- **Conflicts:** a popup, "Changed in another window", with **Use theirs** (the form opens
  again from the new snapshot) and **Save mine** (`apply` again, with the new snapshot as
  `old`). One popup for all entities of the save.
- **Failures:** the full screens of [storage.md](storage.md#start-and-failures): "Update app"
  (`newer`), the message and "Try again" (`unavailable`), and the damaged screen.
- **Goals in the chart:** a line at the minimum and a line at the maximum, if given. No band,
  no red, no part that shows what remains. The label shows the numbers: `≥ 120 g`, `≤ 2000`,
  `150–250 g`, `no goal`.
- **Values not given** count as 0 in totals, as in 0.2. No marker.
- **Fiber** is a nutrient on each screen that shows nutrients.

### The food form (was the product form)

- **Base:** a `g | ml` switch, with one set of values. The switch changes the label of the
  values, not the numbers: a note says "the values stay as typed". The units change their
  base with it.
- **Values:** per 100 of the base, or "per [unit ▾]" as today. On save, the form changes them
  to per 100, rounded to 3 decimals at most.
- **Units:** a name and a size in the base (`slice: 30 g`). The name can be empty; the form
  warns about a name that repeats. The order is the picker order. The × of a unit deletes it,
  also if a meal uses it. A unit that is not saved yet goes from the draft.
- **No recipes:** `RecipeForm` goes, and the recipe parts of the picker and the ingredient
  editor go.

## Screens

| Screen        | What changes                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| App shell     | `useSnapshot`; the full failure screens; the conflict popup                                                         |
| Day           | reads its day; goal lines; quick buttons from `preferences`                                                         |
| Meal composer | reads from 30 days ago; ingredients `{food_id, unit_id?, amount}`; new foods and units in one `apply` with the meal |
| Food form     | as above                                                                                                            |
| Library       | foods only                                                                                                          |
| Goals         | at least and at most for each nutrient; no history                                                                  |
| Settings      | export and import of the 0.3 backup; reset; Gemini keys in `kcal-settings`                                          |

## Parked (to discuss)

- **Deleted records on screen.** Proposed: "(deleted)" before the name; each search, picker and
  list shows the deleted entries at the end; the editor offers a two-tap Undelete. Do deleted
  meals follow the same rule? `storage.md` (Deleted records) then tells only the store.
- **Barcodes:** unique or not, an entity of their own or not, what a scan does (also for a
  deleted food), and if the screens show them.

## Later (after the port)

- Totals that are not complete (a food without `fiber_g`) show `≥ 12 g`.
- A better goal chart: the band between minimum and maximum, red over the maximum.
- Values are typed per 100, or per a unit that the form adds at once (maybe without a name).
- The conflict popup highlights the entities that changed.

## Order of work

All on the branch `idb-store`, in one port. The files keep their names: the 0.3 code replaces
the 0.2 code in place. Between commits, the branch can be partly broken (the store is new, the
screens are not yet). It goes to `main` only when the app works again.

1. The data layer, with tests: the 0.3 types and checks in `src/core`, `src/data/store.ts`,
   `settings.ts`, `inbox.ts`, and the 0.3 backup in `src/data/backup.ts`.
2. The app shell: `useSnapshot`, the save helper, the failure screens, the conflict popup.
3. The screens.
4. Remove what is left of 0.2: `src/state/store.ts`, `src/core/change.ts`,
   `src/data/storage.ts`, `src/data/db.ts`, the 0.2 parts of `src/core/validate.ts`.
5. Move the data of the phone ([convert.md](convert.md)).
