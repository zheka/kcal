# Moving data to a new data model

This document is about the move of data from an older format to the current one
(`storage.md`). Status (2026-12-12): **proposed, not built** (from 0.3).

From 0.3 on, the app converts data itself: one converter for each older minor, straight to the
current format, in the upgrade and in import (`storage.md`, Converters). This document tells,
for each converter, what it changes, what it makes up and when it fails. When the format gets
a new minor, each section here changes to say how its data reaches the new format.

## From 0.3

The converter `0.3` takes each `0.3.x` (`0.3.0` to `0.3.3`: patches only add optional fields)
to `0.4.0`.

**Changed:**

- **Times.** Each Unix millisecond time becomes a time string (`storage.md`, The data):
  `consumed_at` of meals, `deleted_at` of foods, units and meals. A 0.4 backup's
  `exported_at` is written new; the 0.3 file's is not read.

**Made up:**

- **The zone of each time.** 0.3 times have none: each gets the offset of the phone's
  current zone at that moment (with its summer time). A meal eaten in another zone keeps its
  moment, but shows the local time of the phone's zone, as it did in 0.3. Data converted on two
  phones in two zones gives two different files.

**Fails** (the problems name the record and the field):

- A time that is not a safe integer, or that is before year 0 or after year 9999.

Everything else is copied as it is; the check of 0.4 then finds any other problem.

## From 0.2

No converter: 0.2 data moved to 0.3 once, by hand, from a backup converted on the side with
its ambiguities settled for that backup (2026-11-28). The app refuses 0.2 data.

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
