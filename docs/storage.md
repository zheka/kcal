# Storage

This document is the design of all data that kcal keeps in the browser. Status (2026-11-27):
**proposed, not built.** It replaces the `localStorage` storage and the 0.2.x data model.

## What the app keeps, and where

| Data               | Where                                                     | In a backup | Writers              |
| ------------------ | --------------------------------------------------------- | ----------- | -------------------- |
| Stored data        | IndexedDB `kcal`: `foods`, `meals`, `goals`, `settings`   | yes         | app windows          |
| Secrets (API keys) | IndexedDB `kcal`: `secrets`                               | no          | app windows          |
| Shares (the inbox) | IndexedDB `kcal-share`: `inbox`                           | no          | service worker, app  |
| Unsaved forms      | memory (`src/ui/drafts.ts`)                               | no          | one window           |
| Lab data           | IndexedDB `kcal-lab-*`                                    | no          | lab pages            |
| App files          | Cache Storage (Workbox precache)                          | no          | service worker       |
| Old stored data    | `localStorage` key `kcal`: not read (see Moving 0.2 data) | —           | versions up to 0.2.x |

The app asks for persistent storage, so the browser does not delete any of it.

## Rules

1. **The database is the truth.** A screen shows a snapshot of it. An old snapshot can give a
   conflict, not bad data. A read never writes.
2. **Each write is one IndexedDB transaction.** No other writer comes between its reads and
   its writes. The code in it is synchronous: it waits only for IndexedDB requests.
3. **A local change names the old and the new state of each entity that it touches.** It
   writes only if the old state is the stored state.
4. **A child needs its parent:** ingredient and quick button → food (and its unit). A parent
   edit never makes a child invalid. Thus, each check is local: it reads one record.
5. **The user does not delete records.** A delete sets `deleted_at`. The garbage collection
   deletes the record later, when nothing uses it.
6. **Nothing throws to the screens.** Each call gives a result. The store has no signals.

## The data

Think of all data as one JSON document. Each entity is one record of it. Below, `?` marks an
optional field, and `[T]` a list of `T`.

<!-- prettier-ignore -->
```yaml
Nutrients:                 # omitted is "nothing here", 0 is a value
  kcal?: number
  protein_g?: number
  fat_g?: number
  carbs_g?: number
  fiber_g?: number
  water_ml?: number

NutritionLabel:
  is_base_in_ml: boolean
  per_100: Nutrients       # 1 value or more; omitted: not given

Food:
  id: string
  name: string
  barcodes: [string]
  label: NutritionLabel
  units: [FoodUnit]        # in picker order, after the base
  deleted_at?: string

FoodUnit:
  id: string
  name: string
  amount_in_base: number
  deleted_at?: string

Meal:
  id: string
  consumed_at: string
  ingredients: [Ingredient]
  deleted_at?: string

Ingredient:
  food_id: string
  unit_id?: string         # one of the food's units; omitted: in the base
  amount: number

Goals:                     # one record
  daily: [Goal]            # set_at increases

Goal:                      # per day
  set_at: string
  at_least: Nutrients
  at_most: Nutrients       # both {}: no goals from that day on

Settings:                  # one record
  quick_buttons: [QuickButton]

QuickButton:               # food_id and amount: both or none
  label: string
  food_id?: string
  unit_id?: string         # only with food_id
  amount?: number
```

- **Names:** stored fields are snake_case. A boolean starts with `is_`. A reference is
  `<entity>_id`. Ids are UUIDs that the client makes. Times are UTC, to the millisecond.
- **Base.** A food has one base: g or ml. Its label gives values for 100 of it. Its units give
  their size in it (`slice`: 30). An ingredient without `unit_id` is in the base. A change of
  `is_base_in_ml` is a relabel: no number changes. Two bases are two foods ("honey" in g,
  "honey" in ml).
- **Food units** are for amounts that repeat (a slice, an egg L, a cup). Anything else is in
  g or ml. A unit is live: a new size changes each meal in it, as the label does. Before Save,
  the editor shows how many meals use the unit. A new food has no units. A picker shows the
  base first, then the units in their order.
- **A unit stays.** An edit never removes a unit from its food or changes its id; a delete
  sets `deleted_at`. Thus, each `unit_id` resolves. Only the garbage collection removes units.
- **Unit names are unique in their food**, among units that are not deleted: trimmed, case
  ignored. `g` and `ml` are not unit names. An undelete checks this again.
- **Else nothing is unique but ids.** Food names, barcodes, and foods in a meal can repeat. A
  form shows a hint for a food with the same name and base. A scan that finds two foods shows
  both.
- **Nutrients:** add a nutrient as a new optional field; old records do not have it. Remove a
  nutrient only with a migration, which deletes its values.
- **Goals:** a nutrient in `at_least` and `at_most` is a range, with `at_least ≤ at_most`.
  Each number is 0 or more.
- **Indexes:** `foods.barcodes`, `meals.consumed_at`, and `meals.food_ids`. The database
  writes this last field (the foods of the ingredients) for the index, and removes it on a
  read. The database version is the schema version.

## Local changes

`apply(old, new)` adds and edits entities. `old` has the touched entities as the user saw them
(an added entity is not in it). `new` has their new state, and each id of `old`. A delete is
an edit that sets `deleted_at`. The client makes the ids, so a change can be sent again.

In one transaction, `apply`:

1. Reads each touched entity. If all are as in `new`: stop with `ok` (the change was written
   before). If one is not as in `old` (absent, if not in `old`): `conflict`.
2. Reads the parent of each entity in `new` (the food of each ingredient and quick button).
   If it is not stored and not in `new`: `conflict`. If it lacks the `unit_id`: `invalid`.
3. Checks the shape of each entity in `new`, and that a food keeps each stored unit and its
   id. If a check fails: `invalid`.
4. Writes `new`.

**The loop.** A form copies `old` from the snapshot of its screen, and keeps the draft in
memory until Save or Cancel. Save sends `apply(old, draft)`. After `ok`, the form goes back,
and the screen reads again (a screen that stays calls `reload`). A `conflict` gives the stored
state of each id that failed. The form shows the fields where it is not `old`, and the user
keeps the draft (a new `apply`, with the stored state as `old`) or takes the stored state.

**Deleted records** stay until the garbage collection; an undelete removes `deleted_at`. The
day, its totals and recent foods do not show deleted meals. A unit is deleted if it or its
food is. Search, editors and old meals show "(deleted) nutella"; the pickers do not.

## Global operations

Each is one transaction on all data stores.

- **Import:** checks all data, clears the data stores, writes all records.
- **Reset** ("Delete all data"): clears the data stores and writes fresh data: water (in ml),
  a quick button for 250 ml of it, and an empty quick button.
- **Garbage collection**, after each start, of what was deleted 7 days ago or more: meals;
  then units that no meal (deleted or not) and no quick button uses (it writes their foods);
  then foods that no meal and no quick button uses.
- **Export** is `read('all')` (below), written as a backup document.

## Reads

A read is one read-only transaction. It gives a **snapshot**: the whole library (with deleted
foods and units) and the meals of the query. Thus, each reference in it resolves.

- Deleted meals are not in it, except by `ids` or with `with_deleted`.
- `between` is UTC, `from` included, `to` not. A query can have more than one range: the meal
  form asks for its meal and the last 30 days (recent foods, last amounts) in one read.
- The store keeps no data. A screen reads when it opens, and holds its snapshot. Another
  window's write shows after the next read here; a write from an old snapshot gets `conflict`.
- Values from a snapshot (the food table, totals) are calculated once for each snapshot.

## Start and failures

Open `kcal` at the schema version of this app. If it has no data, write fresh data (as reset).
Then run the garbage collection. Calls wait for the start.

- `newer`: the open fails with `VersionError`, or a newer tab sends `versionchange`. The
  database closes its connection at once, so the other tab can upgrade.
- `unavailable`: the open fails, or the browser closes the connection.
- After this, each call gives that reason. On the first such result, `App` shows a full
  screen: "Update app", or the message and "Try again". Both reload the page.

## Moving 0.2 data

Once only, and not in the app: download a 0.2.0 backup, convert it with
`scripts/convert-0.2.ts` (node), and import the result. Then delete the script.

- A product becomes one food for each of its bases that something uses; with two, the ml food
  gets " (ml)" after its name. Values per 1 become `per_100`; `protein` becomes `protein_g`.
- A product unit goes, with its id, to the food of its base.
- An ingredient `{food, unit, amount}` becomes `{food_id, unit_id, amount}`; with `g` or `ml`
  it has no `unit_id`. Quick buttons are converted in the same way. Recipes: the script
  stops.
- Goal sets become `goals.daily`. A 0.2 goal has no direction: kcal, fat and carbs go to
  `at_most`; protein, fiber and water go to `at_least`.

## Interfaces

The store (`src/data/store.ts`) is the only user of IndexedDB `kcal`. It has the schema and
one function for each transaction. It opens the database at the first call, and turns each
error into a result.

<!-- prettier-ignore -->
```ts
type Library = { foods: Food[]; goals: Goals; settings: Settings }; // foods with their units
type Snapshot = Library & { meals: Meal[] }; // meals in consumed_at order
type Entities = Partial<Snapshot>;
type MealQuery =
  | { between?: [from: string, to: string][]; ids?: string[]; with_deleted?: boolean }
  | 'all'; // every record, deleted too
type Failure =
  | { ok: false; reason: 'conflict'; stored: Entities; missing: string[] }
  | { ok: false; reason: 'invalid'; problems: string[] }
  | { ok: false; reason: 'storage' | 'unavailable' | 'unexpected'; message: string }
  | { ok: false; reason: 'newer' };
type Result<T = void> = { ok: true; value: T } | Failure;

interface Store { // never throws
  read(query: MealQuery): Promise<Result<Snapshot>>;
  apply(old: Entities, next: Entities): Promise<Result>; // local
  importAll(all: Entities): Promise<Result>; // global
  reset(): Promise<Result>; // global
}
function useSnapshot(query: MealQuery): { snapshot?: Snapshot; failure?: Failure; reload(): void };
```

The store runs `collectGarbage(now)` after the start; tests call it with a later `now`. The
backup is `{ version: 'kcal 0.3.0', foods, meals, goals, settings }`.

## Secrets

API keys are in `kcal`, store `secrets`, by name. They are not in a backup or an export, and
reset and import keep them. Device settings that are not in a backup use a store like this.

## The inbox

- The share target (`share-target.md`) puts each share in a separate database, `kcal-share`,
  store `inbox`. Thus, the service worker does not depend on the schema version of `kcal`.
- **Writers only add** a record for each share. **The app takes the shares** after the start:
  one transaction reads all records and clears the store. A share opens an unsaved form.

## Tests

`fake-indexeddb` against the store: two stores on one database are two windows;
`forceCloseDatabase` and a newer database version give the failures. Each rule, `apply` step
and read rule has a test; the conversion script has one. E2E: blocked storage.

## Open

- **Dish:** a named group of ingredients in a meal. Later.
- **Undelete of meals** in the UI. **Totals with values not given** (no `fiber_g`)?
- **Shares on reload** (`sessionStorage`)?
- **`backup-format.md` and `design.md`** still tell the 0.2 model. Update them to this one.
