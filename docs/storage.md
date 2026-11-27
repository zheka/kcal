# Storage

This document is the design of all data that kcal keeps in the browser. Status (2026-11-27):
**proposed, not built.** It replaces the `localStorage` storage and the 0.2.x data model.

## What the app keeps, and where

| Data               | Where                                                                 | In a backup | Writers              |
| ------------------ | --------------------------------------------------------------------- | ----------- | -------------------- |
| Stored data        | IndexedDB `kcal`: `foods`, `food_units`, `meals`, `goals`, `settings` | yes         | app windows          |
| Secrets (API keys) | IndexedDB `kcal`: `secrets`                                           | no          | app windows          |
| Shares (the inbox) | IndexedDB `kcal-share`: `inbox`                                       | no          | service worker, app  |
| Unsaved forms      | memory (`src/ui/drafts.ts`)                                           | no          | one window           |
| Lab data           | IndexedDB `kcal-lab-*`                                                | no          | lab pages            |
| App files          | Cache Storage (Workbox precache)                                      | no          | service worker       |
| Old stored data    | `localStorage` key `kcal`                                             | —           | versions up to 0.2.x |

The app asks for persistent storage, so the browser does not delete any of it.

## Rules

1. **The database is the truth. Memory is a view:** an old view gives a conflict, not bad data.
   A read never writes.
2. **Each write is one IndexedDB transaction.** No other writer comes between its reads and
   its writes. The code in it is synchronous: it waits only for IndexedDB requests.
3. **A local change names the old and the new state of each entity that it touches.** It
   writes only if the old state is the stored state.
4. **A child needs its parent:** ingredient and quick button → food unit → food. A parent
   edit never makes a child invalid. Thus, each check is local.
5. **The user does not delete foods and food units.** A delete marks them. The garbage
   collection deletes them when nothing uses them.
6. **Nothing throws to the screens.** A read or a write gives a result. The state of the
   storage is a status, and one function sets it.

## The data

Think of all data as one JSON document. Each entity is one record of it.

<!-- prettier-ignore -->
```ts
type NutrientValues = { // each optional: omitted is "not given", 0 is a value
  kcal?: number; protein_g?: number; fat_g?: number;
  carbs_g?: number; fiber_g?: number; water_ml?: number;
};
type NutritionLabel = { is_base_in_ml: boolean; per_100: NutrientValues }; // 1 value or more
type Food = {
  id: string; name: string; barcodes: string[]; label: NutritionLabel; deleted_at?: string };
type FoodUnit = {
  id: string; food_id: string; name: string; amount_in_base: number; deleted_at?: string };
type Meal = { id: string; consumed_at: string; ingredients: Ingredient[] }; // may be empty
type Ingredient = { food_unit_id: string; amount_in_unit: number };
type Goals = { daily: Goal[] }; // one record; set_at increases
type Goal = { set_at: string; per_day: NutrientValues }; // {}: no goals from that day on
type Settings = { quick_buttons: QuickButton[] }; // one record
type QuickButton = { label: string; food_unit_id?: string; amount_in_unit?: number }; // 2 or 0
```

- **Names:** stored fields are snake_case. A boolean starts with `is_`. A reference is
  `<entity>_id`. Ids are UUIDs that the client makes. Times are UTC, to the millisecond.
- **Base.** A food has one base: g or ml. Its label gives values for 100 of it. Its units give
  their size in it (`slice`: 30). A change of `is_base_in_ml` is a relabel: no number changes.
  Two bases are two foods ("honey" in g, "honey" in ml).
- **Food units.** The editor makes a unit `g` (or `ml`), size 1, for a new food. It is an
  ordinary unit. On a relabel, the editor renames units `g` ↔ `ml` and shows this before Save.
- **Nothing is unique but ids.** Names, barcodes, and units in a meal can repeat. A form shows
  a hint for a food with the same name and base. A scan that finds two foods shows both.
- **Nutrients:** add a nutrient as a new optional field; old records do not have it. Remove a
  nutrient only with a migration, which deletes its values.
- **Indexes:** `foods.barcodes`, `food_units.food_id`, `meals.consumed_at`, and
  `meals.food_unit_ids`. The database writes this last field (the units of the ingredients)
  for the index, and removes it on a read. The database version is the schema version.

## Local changes

`apply(old, new)` adds, edits and deletes entities. `old` has the touched entities as the user
saw them. `new` has their new state. An entity in `new` only is added; in `old` only, deleted.
A second send of the same change does not add a second entity: the ids are in the change.

In one transaction, `apply`:

1. Reads each touched entity. If it is not as in `old` (absent if not in it): `conflict`.
2. Reads the parent of each entity in `new`. If it is not stored and not in `new`: `conflict`.
3. Checks the shape of each entity in `new`. If a check fails: `invalid`.
4. Writes `new`, and deletes what is in `old` only.

A `conflict` gives what is stored now for each id that failed. The form tells it: "Changed in
another window", "Deleted". An unsaved form stays in memory until Save or Cancel. It keeps
its `old` from when it opened. A new entity gets its id when its form opens.

**Deletes.** A meal is deleted at once. Goals and settings are edited, not deleted. A delete of
a food or a food unit is an edit that sets `deleted_at`; an undelete removes it. A unit is
deleted if it or its food is. Search, editors and old meals show "(deleted) nutella". Recent
foods and the quick-button picker do not show deleted foods.

## Global operations

Each is one transaction on all data stores.

- **Export:** reads all records (read-only).
- **Import:** checks all data, clears the data stores, writes all records.
- **Reset:** as import, with fresh data (water in ml, two quick buttons).
- **Garbage collection**, at start: deletes each food unit deleted (or of a food deleted) 7
  days ago or more that no meal and no quick button uses; then each such food with no units.

## Reads and memory

To discuss. The direction: a read gives a snapshot from one read-only transaction in which
each reference resolves: all foods, food units, goals, settings, and the meals of the last 30
days. After a write (here, or in another window: `BroadcastChannel` `kcal`), screens read again.

## Start

1. Open `kcal` at the schema version of this app. If it has data, use it.
2. If it has no data, read the `localStorage` key `kcal` in a write transaction:
   - 0.2.x data with no recipes that passes the check: convert it (below) and write it;
   - no key, or the marker of step 3: write fresh data;
   - other data: write nothing, show the problem screen.
3. After the commit, replace the key with a marker: a document `kcal 0.3.0`. An old window
   (0.2.x) then shows "Saved by a newer version of the app" and does not write.

**The conversion of 0.2.x data:**

- A product becomes one food for each of its bases that something uses; with two, the ml food
  gets " (ml)" after its name. Values per 1 become `per_100`; `protein` becomes `protein_g`.
- Each food gets a unit `g` or `ml` (size 1). A product unit goes to the food of its base.
- An ingredient `{food, unit, amount}` becomes `{food_unit_id, amount_in_unit}`. Quick buttons
  are converted in the same way. Goal sets become `goals.daily`.

| Status        | Cause                                            | Screen                    |
| ------------- | ------------------------------------------------ | ------------------------- |
| `loading`     | the first read is not complete                   | nothing                   |
| `ready`       | the data is read                                 | the app                   |
| `problem`     | the old data cannot be converted                 | problems, Download, Reset |
| `newer`       | a newer app version changed the database version | Update app                |
| `unavailable` | the database cannot be opened or read            | the message, Try again    |

`newer`: `VersionError` on open, or `versionchange` (the window closes its connection).
**Reset** from the problem screen writes only if the database is still empty. Else it uses
the data that another window wrote, and tells the user.

## Interfaces

The store (`src/state/store.ts`) is the only user of the database (`src/data/dataDb.ts`),
which has the same operations, without signals and results, and `onOtherWindow`.

<!-- prettier-ignore -->
```ts
type Entities = Partial<{
  foods: Food[]; food_units: FoodUnit[]; meals: Meal[]; goals: Goals; settings: Settings }>;
type Status =
  | { kind: 'loading' | 'ready' | 'newer' }
  | { kind: 'problem'; problems: string[]; raw: string }
  | { kind: 'unavailable'; message: string };
type Failure =
  | { ok: false; reason: 'conflict'; stored: Entities; missing: string[] }
  | { ok: false; reason: 'invalid'; problems: string[] }
  | { ok: false; reason: 'storage' | 'unexpected'; message: string };
type Result<T = void> = { ok: true; value: T } | Failure;

interface Store {
  readonly status: ReadonlySignal<Status>;
  readonly changed: ReadonlySignal<number>; // increases after each write: read again
  readonly saving: ReadonlySignal<boolean>; // forms disable Save and Delete
  // reads: to discuss
  apply(old: Entities, next: Entities): Promise<Result>; // local
  exportAll(): Promise<Result<Entities>>; // global
  importAll(all: Entities): Promise<Result>; // global
  reset(): Promise<Result<{ kept: boolean }>>; // global
  refresh(): Promise<Result>; // after `unavailable`: opens again
}
function createStore(db: DataDb): Store; // never throws; `loading` until the first read
```

The backup is `{ version: 'kcal 0.3.0', foods, food_units, meals, goals, settings }`.

## Secrets

API keys are in `kcal`, store `secrets`, by name. They are not in a backup or an export, and
reset and import keep them. Device settings that are not in a backup use a store like this.

## The inbox

- The share target (`share-target.md`) puts each share in a separate database, `kcal-share`,
  store `inbox`. Thus, the service worker does not depend on the schema version of `kcal`.
- **Writers only add** a record for each share. **The app takes the shares** when `ready`:
  one transaction reads all records and clears the store. A share opens an unsaved form.

## Tests

`fake-indexeddb`: two stores on one database are two windows. Each rule and `apply` step has
a test. E2E: the move of 0.2.0 data; an old window and the marker; blocked storage.

## Open

- **Dish:** a named group of ingredients in a meal. Later.
- **Totals with values not given** (most foods have no `fiber_g`): show what they cover?
- **Shares and reloads.** A reload loses a taken share. Keep unsaved forms in `sessionStorage`?
- **The old `localStorage` key.** Keep the marker. Remove it after all devices use 0.3.
- **`backup-format.md` and `design.md`** still tell the 0.2 model. Update them to this one.
