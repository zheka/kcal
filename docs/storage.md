# Storage

This document is the design of all data that kcal keeps in the browser. Status (2026-11-28):
**proposed, not built.** It replaces the `localStorage` storage and the 0.2.x data model.

## What the app keeps, and where

| Data               | Where                                                      | In a backup | Writers              |
| ------------------ | ---------------------------------------------------------- | ----------- | -------------------- |
| Stored data        | IndexedDB `kcal`: `foods`, `meals`, `goals`, `settings`    | yes         | app windows          |
| Secrets (API keys) | IndexedDB `kcal`: `secrets`                                | no          | app windows          |
| Shares (the inbox) | IndexedDB `kcal-share`: `inbox`                            | no          | service worker, app  |
| Unsaved forms      | memory (`src/ui/drafts.ts`)                                | no          | one window           |
| Lab data           | IndexedDB `kcal-lab-*`                                     | no          | lab pages            |
| App files          | Cache Storage (Workbox precache)                           | no          | service worker       |
| Old stored data    | `localStorage` key `kcal`: not read (see `convert-0.2.md`) | —           | versions up to 0.2.x |

The app asks for persistent storage, so the browser does not delete any of it.

## Rules

1. **The database is the truth.** A screen shows a snapshot of it. An old snapshot can give a
   conflict, not bad data. A read never writes.
2. **Each write is one IndexedDB transaction.** No other writer comes between its reads and
   its writes. The code in it is synchronous: it waits only for IndexedDB requests.
3. **A local change names the old and the new state of each entity that it touches.** It
   writes only if the old state is the stored state.
4. **A child needs its parent:** ingredient → food (and its unit). A parent edit never makes
   a child invalid. Thus, each check is local: it reads the entity and its parents.
5. **The user does not delete records.** A delete sets `deleted_at`. For the store, a deleted
   record is an ordinary record: only the screens (and later the garbage collection) treat it
   as deleted.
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
  units: [FoodUnit]        # named units, in picker order, after the base
  deleted_at?: string

FoodUnit:
  id: string
  name: string             # "": no word ("1 cannoli"), as opposed to "1 mini cannoli"
  amount_in_base: number
  deleted_at?: string

Meal:
  id: string
  consumed_at: string
  ingredients: [Ingredient]
  deleted_at?: string

Ingredient:
  food_id: string
  unit_id?: string         # one of this food's units; omitted: the base unit
  amount: number           # in that unit

Goals:                     # one record, per day, for every day
  at_least: Nutrients
  at_most: Nutrients       # both {}: no goals

Settings:                  # one record
  quick_buttons: [QuickButton]

QuickButton:
  label: string
  ingredient?: Ingredient  # omitted: an empty meal
```

- **Names:** stored fields are snake_case. A boolean starts with `is_`. A reference is
  `<entity>_id`. Ids are UUIDs that the client makes; no two records or units have the same
  id. Times are UTC, to the millisecond.
- **Base.** A food has one base: g or ml. Its label gives values for 100 of it. Its units give
  their size in it (`slice`: 30): an ingredient is `amount × amount_in_base` of the base, with
  1 for the base unit. A change of `is_base_in_ml` is a relabel: no number changes. Two bases
  are two foods ("honey" in g, "honey" in ml).
- **The base unit** is not stored: an ingredient without `unit_id` is in it. For the pickers,
  a snapshot makes one for each food: its name is `g` or `ml` (from the label), and its size
  is 1. It is not edited or deleted; it is deleted if its food is.
- **Food units** are for amounts that repeat (a slice, an egg L, a cup). Anything else is in
  g or ml. A unit is live: a new size changes each meal in it, as the label does. A new food
  has no named units. A picker shows the base unit first, then the named units in their
  order.
- **A unit stays.** An edit never removes a unit from its food or changes its id; a delete
  sets `deleted_at`. Thus, each `unit_id` resolves.
- **Unit names are unique in their food**, among units that are not deleted: trimmed, case
  ignored. `g` and `ml` are not unit names. An undelete checks this again. `""` is a name
  without a word; more than one unit may have it, and the editor warns.
- **Shapes:** a food has a name, trimmed and not empty. Each amount is more than 0:
  `amount` and `amount_in_base`. A meal can have no ingredients.
- **Else nothing is unique but ids.** Food names, barcodes, and foods in a meal can repeat. A
  form shows a hint for a food with the same name and base. A scan that finds two foods shows
  both.
- **Nutrients:** each value is 0 or more, or not given. Add a nutrient as a new optional
  field; old records do not have it. Remove a nutrient only with a migration, which deletes
  its values.
- **Goals:** a nutrient in `at_least` and `at_most` is a range, with `at_least ≤ at_most`.
  There are no past goals: a past day shows the current ones.
- **Indexes:** `foods.barcodes` and `meals.consumed_at`. The database version is the schema
  version.

## Local changes

`apply(old, new)` adds and edits entities. `old` has the touched entities as the user saw them
(an added entity is not in it). `new` has their new state, and each id of `old`. Goals and
settings are one record each, so they need no id. A delete is an edit that sets `deleted_at`.
The client makes the ids, so a change can be sent again.

In one transaction, `apply`:

1. Reads each touched entity. If all are as in `new`: stop with `ok` (the change was written
   before). If one is not as in `old` (absent, if not in `old`): `conflict`.
2. Reads the parent of each entity in `new`: the food of each ingredient (in a meal or a
   quick button). If it is not stored and not in `new`: `conflict`. If it lacks the
   `unit_id`: `invalid`.
3. Checks the shape of each entity in `new`, and that a food keeps each stored unit and its
   id. If a check fails: `invalid`.
4. Writes `new`.

**The loop.** A form copies `old` from the snapshot of its screen, and keeps the draft in
memory until Save or Cancel. Save sends `apply(old, draft)`. After `ok`, the form goes back,
and the screen reads again (a screen that stays calls `reload`). A `conflict` gives the stored
state of each id that failed. The form shows the fields where it is not `old`, and the user
keeps the draft (a new `apply`, with the stored state as `old`) or takes the stored state.

**Deleted records** stay; an undelete removes `deleted_at`. A new ingredient may use a deleted
food or unit (a form opened before the delete). The
day, its totals and recent foods do not show deleted meals. A unit is deleted if it or its
food is. Search, editors and old meals show "(deleted) nutella"; the pickers do not.

## Global operations

Each is one transaction on all data stores.

- **Import:** checks all data, clears the data stores, writes all records.
- **Reset** ("Delete all data"): clears the data stores and writes fresh data: water (in ml),
  a quick button for 250 ml of it, and an empty quick button.
- **Export** is `read('all')` (below), written as a backup document.

## Reads

A read is one read-only transaction. It gives a **snapshot**: the whole library (with deleted
foods and units) and the meals of the query. Thus, each reference in it resolves.

- Deleted meals are not in it, except by `ids` or with `with_deleted`.
- `between` is UTC, `from` included, `to` not. A query can have more than one range: the meal
  form asks for its meal and the last 30 days (recent foods, last amounts) in one read.
- The store keeps no data. A screen reads when it opens, and holds its snapshot. Another
  window's write shows after the next read here; a write from an old snapshot gets `conflict`.
- Values from a snapshot are calculated once for each snapshot: the units of each food (with
  the base unit), the food table, totals. The food records stay as stored.

## Start and failures

Open `kcal` at the schema version of this app. If it has no data, write fresh data (as reset).
Calls wait for the start.

- `newer`: the open fails with `VersionError`, or a newer tab sends `versionchange`. The
  database closes its connection at once, so the other tab can upgrade.
- `unavailable`: the open fails, or the browser closes the connection.
- After this, each call gives that reason. On the first such result, `App` shows a full
  screen: "Update app", or the message and "Try again". Both reload the page.

## Moving 0.2 data

Once only, by a converted backup: see `convert-0.2.md`.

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

The backup is `{ version: 'kcal 0.3.0', foods, meals, goals, settings }`.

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
- **Numbers:** precision and rounding.
- **Garbage collection:** not in the first version; deleted records stay. Later: remove what
  nothing uses, some days after its delete. It writes foods (to remove units), so a form on
  such a food gets a `conflict` that shows no change.
- **Undelete of meals** in the UI. **Totals with values not given** (no `fiber_g`)?
- **Shares on reload** (`sessionStorage`)?
- **`backup-format.md` and `design.md`** still tell the 0.2 model. Update them to this one.
