# Storage

This document is the design of all data that kcal keeps in the browser. Status (2026-11-28):
**proposed, not built.** It replaces the `localStorage` storage and the 0.2.x data model.

## What the app keeps, and where

| Data               | Where                                                      | In a backup | Writers              |
| ------------------ | ---------------------------------------------------------- | ----------- | -------------------- |
| Stored data        | IndexedDB `kcal`: `foods`, `meals`, `goals`, `preferences` | yes         | app windows          |
| Device settings    | IndexedDB `kcal-settings`: `settings`                      | no          | app windows          |
| Shares (the inbox) | IndexedDB `kcal-share`: `inbox`                            | no          | service worker, app  |
| App files          | Cache Storage (Workbox precache)                           | no          | service worker       |
| Old stored data    | `localStorage` key `kcal`; `kcal`: `secrets`; not read     | —           | versions up to 0.2.x |

The app asks for persistent storage. If the browser grants it, it does not delete the data to
free space.

## Rules

1. **The database is the truth.** A caller holds a snapshot of it. An old snapshot can give a
   conflict, not bad data. A read never writes, and checks what it gives.
2. **Each write is one IndexedDB transaction.** No other writer comes between its reads and
   its writes. The code in it is synchronous: it waits only for IndexedDB requests.
3. **A local change names the old and the new state of each entity that it touches.** It
   writes only if the old state is the stored state.
4. **A child needs its parent:** ingredient → food (and its unit). A parent edit never makes
   a child invalid. Thus, each check is local: it reads the entity and its parents.
5. **The user does not delete records.** A delete sets `deleted_at`. For the store, a deleted
   record is an ordinary record: only its callers (and later the garbage collection) treat it
   as deleted.
6. **Nothing throws to the callers.** Each call gives a result. The store has no signals.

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
  salt_g?: number
  water_ml?: number
  alcohol_g?: number       # grams of ethanol (docs/food-data.md)

NutritionLabel:
  is_base_in_ml: boolean
  per_100: Nutrients       # 1 value or more; omitted: not given

Food:
  id: string
  name: string
  barcodes: [string]
  label: NutritionLabel
  units: [FoodUnit]        # named units, in their order (the order is data)
  deleted_at?: Time

FoodUnit:
  id: string
  name: string             # "": no word ("1 cannoli"), as opposed to "1 mini cannoli"
  amount_in_base: number
  deleted_at?: Time

Meal:
  id: string
  consumed_at: Time
  ingredients: [Ingredient]
  deleted_at?: Time

Ingredient:
  food_id: string
  unit_id?: string         # one of this food's units; omitted: the base unit
  amount: number           # in that unit

Goals:                     # one record, per day, for every day
  at_least: Nutrients
  at_most: Nutrients       # both {}: no goals

Preferences:               # one record
  quick_buttons: [QuickButton]
  hidden_nutrients?: [Nutrient]  # the day chart's hidden bars, in display order; omitted: none

QuickButton:
  label: string
  ingredient?: Ingredient  # omitted: an empty meal

Time: string               # "2026-12-12T08:30:15.123+01:00" (below)
```

- **Names:** stored fields are snake_case. A boolean starts with `is_`. A reference is
  `<entity>_id`. Ids come from the store's `newId()`, so each is unique: the rest of the app
  does not know how they are made (UUIDs). A time is named `<event>_at`: `consumed_at`,
  `deleted_at`, and `exported_at` (backup).
- **A time** is an ISO 8601 string with milliseconds and an offset,
  `YYYY-MM-DDTHH:mm:ss.sss±HH:MM`: the local date and time where it happened, and the offset of
  that place then. A new time takes the phone's zone at that moment (`toTime(date)` in
  `src/core/time.ts`). Thus, a meal stays at 08:30 on its day after a trip or a change of
  clocks.
  - **Its local date is its first 10 characters**, and its local time is the rest up to the
    offset: the app reads both from the string, never through the phone's zone.
  - **Its moment** is `Date.parse(time)`: for durations and for "now".
  - **The store orders times as strings**: by local date, then local time. Two times of one
    day in two zones are thus in the order of their clocks, not of their moments.
  - UTC is `+00:00`, never `Z`, so each moment in one place has one string.
- **Base.** A food has one base: g or ml. Its label gives values for 100 of it. Its units give
  their size in it (`slice`: 30): an ingredient is `amount × amount_in_base` of the base, with
  1 for the base unit. A change of `is_base_in_ml` is a relabel: no number changes. Two bases
  are two foods ("honey" in g, "honey" in ml).
- **The base unit** is not stored and has no id: an ingredient without `unit_id` is in it. It
  is `g` or `ml` (from the label), with size 1. It is not edited or deleted.
- **Food units** are for amounts that repeat (a slice, an egg L, a cup). Anything else is in
  g or ml. A unit is live: a new size changes each meal in it, as the label does.
- **A unit stays.** An edit never removes a unit from its food or changes its id; a delete
  sets `deleted_at`. Thus, each `unit_id` resolves.
- **Names are free text.** The store does not check names and labels (of foods, units and
  quick buttons): any string is valid, `""` too.
- **Shapes:** a record has only the fields of its type, each of its type. Each number is
  finite (not `NaN` or `Infinity`). Each time has the form above, with a real date and time
  (no `2026-02-30`, no `24:00`) and an offset from `-12:00` to `+14:00` (`-00:00` is
  `+00:00`). Each amount is more than 0: `amount` and `amount_in_base`. A meal
  can have no ingredients. The store keeps each number as given: precision and rounding are
  for the callers. Each id and each reference (`food_id`, `unit_id`), where given, is a
  non-empty string; so is each barcode. A field whose value is `undefined` is not given.
- **Nothing is unique but ids.** Names, barcodes, and foods in a meal can repeat.
- **Nutrients:** each value is 0 or more, or not given. A new nutrient is a new optional
  field (a patch: older records do not have it). Removing a nutrient is not compatible: a new
  minor, and a converter (`convert.md`).
- **Goals:** a nutrient in `at_least` and `at_most` is a range, with `at_least ≤ at_most`.
  There are no past goals: the goals apply to every day, past days too.
- **Indexes:** `foods.barcodes` and `meals.consumed_at` (by the string: local date, then
  local time).

## Local changes

`apply(old, new)` adds and edits entities. `old` has the touched entities as the user saw them
(an added entity is not in it). `new` has their new state, and each id of `old`. Goals and
preferences are one record each, so they need no id. A delete is an edit that sets `deleted_at`.
Its ids are made before it (`newId()`), so a change can be sent again.

`apply`:

1. Checks the shape of each entity in `new` (each unit id once in its food), and that `new`
   has each id of `old`. If a check fails: `invalid`. This step reads nothing.
2. In one transaction: reads each touched entity. Two states are the same if their normalized
   JSON is (sorted keys, no `undefined`). If all are as in `new`: stop with `ok` (the change
   was written before). If one is not as in `old` (absent, if not in `old`): `conflict`. If a
   food in `new` does not keep each stored unit and its id: `invalid`.
3. Reads the parent of each entity in `new`: the food of each ingredient (in a meal or a
   quick button). If it is not stored and not in `new`: `conflict` (on that food). If it does
   not have the `unit_id`: `invalid`.
4. Writes `new`.

**A conflict** gives the ids of the entities that failed, by kind (`foods: [f1, f2]`,
`meals: [m3]`, `goals`, `preferences`). A new `apply` with a new snapshot as `old` writes over
the stored state.

**Deleted records** stay; an undelete removes `deleted_at`. A new ingredient may use a deleted
food or unit (a change made from a snapshot older than the delete). A unit is deleted if it or
its food is. The callers decide how to show deleted records.

## Global operations

Each is one transaction on all data stores of `kcal` (`foods`, `meals`, `goals`,
`preferences`).

- **Import:** checks all records, clears the stores, writes the records.
- **Reset** ("Delete all data"): clears the stores and writes fresh data: water (in ml), no
  goals (`at_least` and `at_most` are `{}`), and preferences with a quick button for 250 ml of
  water and an empty quick button.
- **Export** gives every record, with the check of a read (below). If a check fails, or the
  database is older: `damaged`. Thus, each export can be imported.
- **Rescue export** gives each store as stored, without the check, and the problems that the
  check finds. It is for damaged data, which export does not give. Import does not take it.

## Reads

A read is one read-only transaction. It gives a **snapshot**: the whole library, and the
meals of a query. Thus, each reference in it resolves.

- **Deleted records are in it**, as stored (rule 5): the callers deal with them.
- **The query** names meals in two ways: a range of local dates (`from` included, `to` not;
  an omitted end is open), and a list of ids. The range has each meal whose `consumed_at`
  starts with a date in it: a day is its meals' local date, whatever zone the phone is in
  now. The snapshot has the meals of the range and the meals with the ids, each once. Thus, a
  caller can read a meal by its id, on any day. An id that is not stored is not in the
  snapshot.
- A date that is not a real `YYYY-MM-DD`, or an id that is not a non-empty string, gives
  `invalid`.
- **The store keeps no data.** A caller holds its snapshot. Another window's write shows in
  the next read; a write from an old snapshot gets `conflict`.
- **A read checks its snapshot** with the checks of `apply` steps 1 and 3, as import does.
  Only the snapshot: the library and the meals of the query. If a check fails:
  `damaged`. Thus, the callers get only valid data.

## Start and failures

**The format version** is semver: `kcal 0.4.0`. The backup has it. The IndexedDB version is
major × 1 000 000 + minor × 1 000 + patch (`0.4.0`: 4000), so each format change makes it
higher. **Compatible** is the same major, or while `0.x`, the same minor. A new optional field
(a new nutrient) is a patch; a change that older data does not fit is a new minor, with a
converter (below).

Open `kcal` at the version of this app:

- No database (a new device), or one with no data stores (version 1: 0.2's `kcal`, with only
  `secrets`): the upgrade creates the data stores and writes fresh data (as reset). It does not
  read or remove the old store `secrets`: a cleanup build after the move removes it.
- An older compatible database: the upgrade adds only what the schema needs (an index). It
  does not change records.
- An older database that is not compatible: the upgrade converts it (Converters, below).
  If it has no converter for that version, or the converter or the check fails, it aborts:
  the database stays as it was, and calls give `damaged`.

Calls wait for the start.

- `newer`: the open fails with `VersionError`, or a newer tab sends `versionchange`. The
  database closes its connection at once, so the other tab can upgrade.
- `unavailable`: the open fails, or the browser closes the connection.
- After `newer` or `unavailable`, each call gives that reason.
- `storage`: a write fails, for example the disk is full (`QuotaExceededError`). Nothing is
  written.
- `unexpected`: any other error, a bug. Nothing is written.
- `storage` and `unexpected` are for one call: the next call can work.
- `damaged`: the upgrade of an older database failed, or a read or an export finds data that
  fails the check. Rescue export, import and reset still work.
- **On an older database** (the upgrade failed), rescue export opens it at its own version and
  gives each store as stored (but `secrets`), with that version. Import first converts and
  checks all records. Only then does it delete the database, create it at this version and
  write the records. Reset deletes the database and creates it with fresh data.

## Converters

Other people use kcal: their data moves to a new format in the app, with no help.

- **One converter for each older minor**, straight to the current format: `0.3` (each `0.3.x`)
  → `0.4.0`. At each new minor, each converter changes to give the new format, and the last
  format gets one. Thus, data is converted once, by one function, whatever its version. A
  version with no converter (`0.2` and older) is not read.
- **A converter is a pure function** on the records of each store (`foods`, `meals`, `goals`,
  `preferences`), in `src/data/convert.ts`. It is synchronous, so it runs in a transaction.
  It fails, with its problems, on a value that it cannot convert. It does not check the rest:
  the check of this version does, after it.
- **It runs in two places:** in the upgrade transaction, on the stored records, and in import,
  on the records of an older backup file. Both write only what passes the check of this
  version (as import does): in the upgrade, a failure aborts it.
- **What each converter changes**, and what it makes up, is in `convert.md`.

## Interfaces

The store (`src/data/store.ts`) is the only user of `kcal`. It has the schema and
one function for each transaction. It opens the database at the first call, and turns each
error into a result.

<!-- prettier-ignore -->
```ts
type Library = { foods: Food[]; goals: Goals; preferences: Preferences }; // foods with their units
type Snapshot = Library & { meals: Meal[] }; // meals in consumed_at order (as strings), then id
type Entities = Partial<Snapshot>;
type MealQuery = { from?: string; to?: string; ids?: string[] }; // local dates: from included, to not
type Failure =
  | { ok: false; reason: 'conflict'; conflicts: Conflicts }
  | { ok: false; reason: 'invalid'; problems: string[] }
  | { ok: false; reason: 'storage' | 'unavailable' | 'unexpected'; message: string }
  | { ok: false; reason: 'newer' | 'damaged' };
type Conflicts = { foods?: string[]; meals?: string[]; goals?: true; preferences?: true };
type Result<T = void> = { ok: true; value: T } | Failure;
type RescueData = { version: string; stores: Record<string, unknown[]>; problems: string[] };

interface Store { // never throws
  newId(): string; // for each new record or unit
  read(query: MealQuery): Promise<Result<Snapshot>>; // the range, and the ids
  apply(old: Entities, next: Entities): Promise<Result>; // local
  importAll(all: Snapshot): Promise<Result>; // global
  exportAll(): Promise<Result<Snapshot>>; // all data, checked; else damaged
  exportRescue(): Promise<Result<RescueData>>; // as stored, at its version, not checked
  reset(): Promise<Result>; // global
}
```

The store does not read or write files: `importAll` takes records, and `exportAll` and
`exportRescue` give them. `RescueData.version` is the format of the database (`kcal 0.4.0`).
`problems` has what the check finds, and is empty if it finds nothing. An older database is
not checked: its one problem says that its format is older.

## Settings

A setting is for this device only, for example the Drive backup's setup. Preferences are for the user, so
they are in `kcal` and in the backup.

- **Settings are in a separate database**, `kcal-settings`, store `settings`, by name.
- **A setting is not in the format**: its times (Drive's `last_backup_at`) stay Unix
  milliseconds, as the inbox's do.
- **No setting goes out of the device.** Backup and export do not read `kcal-settings`. Import
  and reset do not change it. Thus, nothing secret needs a special rule.
- **Its schema does not change:** version 1. Thus, a new `kcal` schema does not delete the
  settings.
- **A failure is for its call.** If `kcal-settings` does not open, each settings call gives
  the failure; `kcal` does not depend on it.

<!-- prettier-ignore -->
```ts
interface Settings { // src/data/settings.ts; never throws
  get(name: string): Promise<Result<string | undefined>>;
  set(name: string, value: string): Promise<Result>; // "": remove the setting
}
```

## The inbox

- **A separate database**, `kcal-share`, store `inbox`, keeps the shares. Its writer, the
  service worker, thus does not depend on the schema version of `kcal`.
- **Writers only add** a record for each share. **`take`** reads all records and clears the
  store, in one transaction.
- The inbox (`src/data/inbox.ts`) is the only user of `kcal-share` in the app:
  `take(): Promise<Result<Share[]>>`.

## Tests

`fake-indexeddb` against the store: two stores on one database are two windows;
`forceCloseDatabase` and a newer database version give the failures. Each rule, `apply` step
and read rule has a test. E2E: blocked storage.

## Open

- **Dish:** a named group of ingredients in a meal. Later.
- **Garbage collection:** not in the first version; deleted records stay. Later: remove what
  nothing uses, some days after its delete. It writes foods (to remove units), so a change
  from an older snapshot of such a food gets a `conflict` that shows no change.
