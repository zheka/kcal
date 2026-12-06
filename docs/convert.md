# Moving data to a new data model

This document is about the move of data from an older data model to the current one
(`storage.md`). Status (2026-11-28): **proposed, not built.**

The app does not convert data. A move is done once for each version that is not compatible
(`storage.md`, Start and failures), by hand and not in the app: a backup of the old version is
converted on the side, step by step with its ambiguities settled for that backup, and
imported. This document tells, for each version, what the move loses.

## From 0.2

0.3 does not read or remove the `localStorage` key `kcal`, or the store `secrets` (the API
keys) of the 0.2 database `kcal`: the 0.2 data stays on the device until the move, even if the
app updates before the backup is taken. A cleanup build after the move removes them. Take the
0.2 backup before the update: after it, the data is reachable only with Chrome remote
debugging. The API key is not carried over: kcal no longer has one.

**Lost by design (agreed):**

- **Goal history.** Only the latest goal set stays: a past day shows the current goals.
- **The link between the g and ml halves of a product.** A product with both bases becomes
  two foods; only their names tie them.

**Made up:**

- **Goal directions.** A 0.2 goal has none: each nutrient gets `at_least` or `at_most`.

**Not in 0.3:**

- **Recipes.** 0.3 has no recipes (dishes come later). A recipe, and each meal or quick button
  that uses it, is settled during the move.
