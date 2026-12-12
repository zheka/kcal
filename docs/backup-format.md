# kcal backup format

The format of kcal's backup file: `kcal 0.4.0`. Status (2026-11-28): **proposed, not built.**
The records and their rules are in [storage.md](storage.md#the-data). This document tells only
how a backup is written and read.

| Version | Change                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------- |
| `0.1.0` | the first format                                                                                |
| `0.1.1` | products may have a `barcode`                                                                   |
| `0.2.0` | products per g and/or per ml; no built-in foods; quick buttons in `settings`                    |
| `0.3.0` | the 0.3 data model ([storage.md](storage.md)): foods with one base, no recipes, one goal record |
| `0.3.1` | nutrients may have `salt_g`                                                                     |
| `0.3.2` | nutrients may have `alcohol_g`                                                                  |
| `0.3.3` | preferences may have `hidden_nutrients`                                                         |
| `0.4.0` | times are ISO 8601 strings with an offset, no longer Unix milliseconds                          |

## Purpose

- **The backup is for restoring the app.** The app reads it. An export for analysis by an AI
  is a different file (design.md, Backup vs analysis export).
- **Each backup can be imported.** It is written only from data that passes the check
  (storage.md, Global operations). Damaged data goes to a rescue file (below), never to a
  backup.
- **Deterministic.** The same data always gives the same file, byte for byte, apart from
  `exported_at`.

## Document

```json
{
  "exported_at": "2026-12-12T19:05:03.207+01:00",
  "foods": [],
  "goals": { "at_least": {}, "at_most": {} },
  "meals": [],
  "preferences": { "quick_buttons": [] },
  "version": "kcal 0.4.0"
}
```

- `exported_at`: when the backup was written, a time (storage.md), in the phone's zone then.
  Import does not use it.
- `version`: `kcal <semver>`. It marks the file as kcal data and versions its format. It is
  not the version of the app.
- The other fields are the records of [storage.md](storage.md#the-data), deleted records too.

## Writing

- **Fields are in alphabetical order** in each object.
- **Lists are in a fixed order:**

  | List                                    | Order                                    |
  | --------------------------------------- | ---------------------------------------- |
  | `foods`                                 | by `id`                                  |
  | `meals`                                 | by `consumed_at` as a string, then `id`  |
  | `units`, `ingredients`, `quick_buttons` | as the user put them (the order is data) |
  | `barcodes`                              | as stored                                |

  Strings are compared by code unit, not by locale. Thus, the order is the same on each
  device.

- **Each list is written, also when it is empty.** An optional field that is not given is
  not written.
- **JSON, UTF-8, 2-space indentation, a final newline.**
- **Times** are as stored: ISO 8601 strings with an offset
  (`2026-12-12T08:30:15.123+01:00`). A script reads the local date from the first 10
  characters, and the moment with any ISO 8601 parser.

## Reading (import)

- **All or nothing.** A file with a problem is refused, with the list of problems. Import does
  not fix data.
- **`backup.ts` checks the document:** JSON, the version (below), and only the fields
  `exported_at`, `foods`, `goals`, `meals`, `preferences` and `version`, each present.
- **The store checks the records** (`importAll`): the checks of `apply`
  ([storage.md](storage.md#local-changes)) on all records, and each reference resolves in the
  file. An unknown field or a missing required field refuses the file.
- **Order is not data**, except in the lists that the user orders. A file in another order is
  accepted.
- **A rescue file** (below) is refused: "This file is not a backup". The app knows it by its
  field `stores`.
- **Version:** the app accepts a compatible version up to its own
  ([storage.md](storage.md#start-and-failures)). A newer file says "update the app". An older
  file that is not compatible goes through the converter of its version
  ([storage.md](storage.md#converters), [convert.md](convert.md)) before the store checks its
  records; the problems of a converter refuse the file, as the check's do. A version with no
  converter (`0.2` and older) is refused.

## The rescue file

The data of a damaged database (storage.md, Start and failures), for a repair by hand. Only
the damaged screen writes it ("Download for rescue"). It is not a backup: import refuses it,
and the Drive backup never writes it.

```json
{
  "exported_at": "2026-12-12T19:05:03.207+01:00",
  "problems": ["food f7: used, but not in the data"],
  "stores": { "foods": [], "goals": [], "meals": [], "preferences": [] },
  "version": "kcal 0.4.0"
}
```

- **File name:** `kcal-rescue-YYYY-MM-DD.json`; a backup is `kcal-backup-YYYY-MM-DD.json`.
- `version`: the format of the data in the file, as for a backup: here the format of the
  database, which can be older than the app.
- `stores`: each store of the database as stored (rescue export), in its stored order.
- `problems`: what the check finds; empty if it finds nothing.
- Written as a backup: fields in alphabetical order, JSON, UTF-8, 2-space indentation, a
  final newline.
