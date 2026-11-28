# Storage

This document is the design of all data that kcal keeps in the browser. Status (2026-11-28):
**proposed, not built.** It replaces the `localStorage` storage and the 0.2.x data model.

## What the app keeps, and where

| Data               | Where                                                      | In a backup | Writers              |
| ------------------ | ---------------------------------------------------------- | ----------- | -------------------- |
| Stored data        | IndexedDB `kcal`: `foods`, `meals`, `goals`, `preferences` | yes         | app windows          |
| Device settings    | IndexedDB `kcal-settings`: `settings` (API keys too)       | no          | app windows          |
| Shares (the inbox) | IndexedDB `kcal-share`: `inbox`                            | no          | service worker, app  |
| Unsaved forms      | memory (`src/ui/drafts.ts`)                                | no          | one window           |
| Lab data           | IndexedDB `kcal-lab-*`                                     | no          | lab pages            |
| App files          | Cache Storage (Workbox precache)                           | no          | service worker       |
| Old stored data    | `localStorage` key `kcal`: not read (see `convert.md`)     | —           | versions up to 0.2.x |

The app asks for persistent storage. If the browser grants it, it does not delete the data to
free space.

## Rules

1. **The database is the truth.** A screen shows a snapshot of it. An old snapshot can give a
   conflict, not bad data. A read never writes, and checks what it gives.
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
  deleted_at?: number

FoodUnit:
  id: string
  name: string             # "": no word ("1 cannoli"), as opposed to "1 mini cannoli"
  amount_in_base: number
  deleted_at?: number

Meal:
  id: string
  consumed_at: number
  ingredients: [Ingredient]
  deleted_at?: number

Ingredient:
  food_id: string
  unit_id?: string         # one of this food's units; omitted: the base unit
  amount: number           # in that unit

Goals:                     # one record, per day, for every day
  at_least: Nutrients
  at_most: Nutrients       # both {}: no goals

Preferences:               # one record
  quick_buttons: [QuickButton]

QuickButton:
  label: string
  ingredient?: Ingredient  # omitted: an empty meal
```

- **Names:** stored fields are snake_case. A boolean starts with `is_`. A reference is
  `<entity>_id`. Ids come from the store's `newId()`, so each is unique: the rest of the app
  does not know how they are made (UUIDs). A time is an integer Unix timestamp in
  milliseconds (`Date.now()`, `date.getTime()`; back with `new Date(ms)`): `consumed_at`,
  `deleted_at`, and `exported_at` (backup) and `since`/`until` (reads) too.
- **Base.** A food has one base: g or ml. Its label gives values for 100 of it. Its units give
  their size in it (`slice`: 30): an ingredient is `amount × amount_in_base` of the base, with
  1 for the base unit. A change of `is_base_in_ml` is a relabel: no number changes. Two bases
  are two foods ("honey" in g, "honey" in ml).
- **The base unit** is not stored and has no id: an ingredient without `unit_id` is in it. It
  is `g` or `ml` (from the label), with size 1. It is not edited or deleted.
- **Food units** are for amounts that repeat (a slice, an egg L, a cup). Anything else is in
  g or ml. A unit is live: a new size changes each meal in it, as the label does. A new food
  has no named units. A picker shows the base unit first, then the named units in their
  order.
- **A unit stays.** An edit never removes a unit from its food or changes its id; a delete
  sets `deleted_at`. Thus, each `unit_id` resolves.
- **Names are for the screens.** The store does not check names and labels (of foods, units
  and quick buttons): any string is valid, `""` too. The forms trim them, and warn about an
  empty name or one that repeats.
- **Shapes:** a record has only the fields of its type, each of its type. Each number is
  finite (not `NaN` or `Infinity`), and each time is a safe integer
  (`Number.isSafeInteger`). Each amount is more than 0: `amount` and `amount_in_base`. A meal
  can have no ingredients. The store keeps each number as given: precision and rounding are
  for the screens.
- **Nothing is unique but ids.** Names, barcodes, and foods in a meal can repeat. A scan that
  finds two foods shows both.
- **Nutrients:** each value is 0 or more, or not given. A new nutrient is a new optional
  field (a patch: older records do not have it). Removing a nutrient is not compatible: a new
  minor, and a move (`convert.md`).
- **Goals:** a nutrient in `at_least` and `at_most` is a range, with `at_least ≤ at_most`.
  There are no past goals: a past day shows the current ones.
- **Indexes:** `foods.barcodes` and `meals.consumed_at`.

## Local changes

`apply(old, new)` adds and edits entities. `old` has the touched entities as the user saw them
(an added entity is not in it). `new` has their new state, and each id of `old`. Goals and
preferences are one record each, so they need no id. A delete is an edit that sets `deleted_at`.
Its ids are made before it (`newId()`), so a change can be sent again.

In one transaction, `apply`:

1. Reads each touched entity. Two states are the same if their normalized JSON is (sorted
   keys, no `undefined`). If all are as in `new`: stop with `ok` (the change was written
   before). If one is not as in `old` (absent, if not in `old`): `conflict`.
2. Reads the parent of each entity in `new`: the food of each ingredient (in a meal or a
   quick button). If it is not stored and not in `new`: `conflict` (on that food). If it does
   not have the `unit_id`: `invalid`.
3. Checks the shape of each entity in `new` (each unit id once in its food), and that a food
   keeps each stored unit and its id. If a check fails: `invalid`.
4. Writes `new`.

**The loop.** A form is a screen: it reads its own snapshot when it opens, and copies `old` from
it. It keeps the draft in memory until Save, or until the form closes. Save sends
`apply(old, draft)`. After `ok`, the form goes back, and the screen reads again (a screen that
stays calls `reload`). A `conflict` gives the ids of the entities that failed, by kind
(`foods: [f1, f2]`, `meals: [m3]`, `goals`, `preferences`). The form reads again and highlights
them. The user keeps the draft (a new `apply`, with the new snapshot as `old`) or takes the
stored state.

**Deleted records** stay; an undelete removes `deleted_at`. A new ingredient may use a deleted
food or unit (a form opened before the delete). The day, its totals and recent foods do not
show deleted meals. A unit is deleted if it or its food is. Search, editors and old meals show
"(deleted) nutella"; the pickers do not.

## Global operations

Each is one transaction on all stores of `kcal`.

- **Import:** checks all records, clears the stores, writes the records. `src/data/backup.ts`
  reads the file first (`backup-format.md`).
- **Reset** ("Delete all data"): clears the stores and writes fresh data: water (in ml), no
  goals (`at_least` and `at_most` are `{}`), and preferences with a quick button for 250 ml of
  water and an empty quick button.
- **Export** gives every record as stored, without the check. Thus, damaged data can be
  downloaded too. `backup.ts` writes the file from the records.

## Reads

A read is one read-only transaction. It gives a **snapshot**: the whole library and the meals
of a range. Thus, each reference in it resolves.

- **Deleted records are in it**, as stored (rule 5): the screens deal with them.
- **The range** is two times (`since` included, `until` not); an omitted end is open. A time
  that is not a safe integer gives `invalid`. The day screen reads its day. The meal form
  reads from 30 days ago (recent foods, last amounts), or from the day of an older meal.
- The store keeps no data. A screen reads when it opens, and holds its snapshot. Another
  window's write shows after the next read here; a write from an old snapshot gets `conflict`.
- **A screen reads again when the page becomes visible** (`visibilitychange`, in
  `useSnapshot`): an app resumed the next day shows what other windows wrote. A form reads
  again too, but keeps its `old` and its draft: only what it shows around the draft changes,
  and Save gives `conflict` if the data changed.
- **A read checks its snapshot** with the checks of `apply` steps 2 and 3, as import does.
  Only the snapshot: the library and the meals of the range. If a check fails:
  `damaged`. Thus, the screens get only valid data.
- Values from a snapshot (the units of each food, the food table, totals) are functions in
  `src/core`, calculated once for each snapshot (cached by it). The store gives only the
  records.

## Start and failures

**The format version** is semver: `kcal 0.3.0`. The backup has it. The IndexedDB version is
major × 1 000 000 + minor × 1 000 + patch (`0.3.0`: 3000), so each format change makes it
higher. **Compatible** is the same major, or while `0.x`, the same minor. A new optional field
(a new nutrient) is a patch; a change that older data does not fit is a new minor.

Open `kcal` at the version of this app. **The app does not convert data:**

- No database (a new device), or one with no data stores (version 1: 0.2's `kcal`, with only
  `secrets`): the upgrade removes the old stores, creates all stores and writes fresh data (as
  reset). It reads nothing old. Thus, the 0.2 API key goes.
- An older compatible database: the upgrade adds only what the schema needs (an index). It
  does not change records.
- An older database with data that is not compatible: the open stops the upgrade, and gives
  `damaged`. The data moves on the side, by a backup (below).

Calls wait for the start.

- `newer`: the open fails with `VersionError`, or a newer tab sends `versionchange`. The
  database closes its connection at once, so the other tab can upgrade.
- `unavailable`: the open fails, or the browser closes the connection.
- After this, each call gives that reason. On the first such result, `App` shows a full
  screen: "Update app", or the message and "Try again". Both reload the page.
- `storage`: a write fails, for example the disk is full (`QuotaExceededError`). Nothing is
  written. The form keeps its draft and shows the message.
- `unexpected`: any other error, a bug. The call shows the message, and nothing is written.
- `storage` and `unexpected` are for one call: no full screen, and the next call can work.
- `damaged`: the database is older and not compatible, or a read finds data that fails the
  check. `App` shows a full screen: the data is damaged, with "Download data" (export, as
  stored), "Import a backup", "Delete all data" (reset) and "Try again". It does not list the
  problems: the user cannot fix them.
- **On an older database**, export opens it at its own version and gives each store as
  stored; `backup.ts` writes the file with that version. That file is the start of the move.
  Import first checks the whole file. Only then does it delete the database, create it at
  this version and write the records. Reset deletes the database and creates it with fresh
  data.

## Moving old data

By hand, once for each version: a backup is converted on the side and imported. What a move
loses is in `convert.md`.

## Interfaces

The store (`src/data/store.ts`) is the only user of `kcal`. It has the schema and
one function for each transaction. It opens the database at the first call, and turns each
error into a result.

<!-- prettier-ignore -->
```ts
type Library = { foods: Food[]; goals: Goals; preferences: Preferences }; // foods with their units
type Snapshot = Library & { meals: Meal[] }; // meals in consumed_at order, then id
type Entities = Partial<Snapshot>;
type MealRange = { since?: number; until?: number }; // since included, until not
type Failure =
  | { ok: false; reason: 'conflict'; conflicts: Conflicts }
  | { ok: false; reason: 'invalid'; problems: string[] }
  | { ok: false; reason: 'storage' | 'unavailable' | 'unexpected'; message: string }
  | { ok: false; reason: 'newer' | 'damaged' };
type Conflicts = { foods?: string[]; meals?: string[]; goals?: true; preferences?: true };
type Result<T = void> = { ok: true; value: T } | Failure;
type StoredRecords = { version: string; stores: Record<string, unknown[]> }; // as stored

interface Store { // never throws
  newId(): string; // for each new record or unit
  read(range: MealRange): Promise<Result<Snapshot>>;
  apply(old: Entities, next: Entities): Promise<Result>; // local
  importAll(all: Snapshot): Promise<Result>; // global
  exportAll(): Promise<Result<StoredRecords>>; // as stored, not checked
  reset(): Promise<Result>; // global
}
function useSnapshot(range: MealRange): { snapshot?: Snapshot; failure?: Failure; reload(): void };
```

The backup is `{ exported_at, foods, goals, meals, preferences, version: 'kcal 0.3.0' }`.
`src/data/backup.ts` writes and reads it (`backup-format.md`). The store does not know the file.

## Settings

A setting is for this device only, for example an API key. Preferences are for the user, so
they are in `kcal` and in the backup.

- **Settings are in a separate database**, `kcal-settings`, store `settings`, by name.
- **No setting goes out of the device.** Backup and export do not read `kcal-settings`. Import
  and reset do not change it. Thus, an API key needs no special rule.
- **Its schema does not change:** version 1. Thus, a new `kcal` schema does not delete the
  settings.
- **A failure does not stop the app.** If `kcal-settings` does not open, the screen that needs
  the setting shows the failure.
- Its name does not start with `kcal-lab-`: "Clear all lab data" deletes those databases.

<!-- prettier-ignore -->
```ts
interface Settings { // src/data/settings.ts; never throws
  get(name: string): Promise<Result<string | undefined>>;
  set(name: string, value: string): Promise<Result>; // "": remove the setting
}
```

## The inbox

- The share target (`share-target.md`) puts each share in a separate database, `kcal-share`,
  store `inbox`. Thus, the service worker does not depend on the schema version of `kcal`.
- **Writers only add** a record for each share. **The app takes the shares** after the start:
  one transaction reads all records and clears the store. A share opens an unsaved form.
- The inbox (`src/data/inbox.ts`) is the only user of `kcal-share` in the app:
  `take(): Promise<Result<Share[]>>`.

## Tests

`fake-indexeddb` against the store: two stores on one database are two windows;
`forceCloseDatabase` and a newer database version give the failures. Each rule, `apply` step
and read rule has a test. E2E: blocked storage.

## Open

- **Dish:** a named group of ingredients in a meal. Later.
- **Garbage collection:** not in the first version; deleted records stay. Later: remove what
  nothing uses, some days after its delete. It writes foods (to remove units), so a form on
  such a food gets a `conflict` that shows no change.
- **Undelete of meals** in the UI. **Totals with values not given** (no `fiber_g`)?
