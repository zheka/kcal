# Moving 0.2 data

This document is the one-time move of 0.2.x data to the 0.3 data model (`storage.md`).
Status (2026-11-28): **proposed, not built.**

Once only, and not in the app: download a 0.2.0 backup, convert it with
`scripts/convert-0.2.ts` (node), and import the result. Then delete the script and this
document.

- **Products:** each product becomes foods, whether something uses it or not. A product with
  one base becomes one food. A product with both becomes two; the ml food gets " (ml)" after
  its name.
- **Values:** per 1 become `per_100`. Each key gets its unit: `protein` becomes `protein_g`,
  and so on, with `water` becoming `water_ml`. `barcode` becomes `barcodes: [barcode]`.
- **Units:** a product unit goes, with its id, to the food of its base.
- **Ingredients:** `{food, unit, amount}` becomes `{food_id, unit_id, amount}`, with the food
  of the unit's base; with `g` or `ml`, it has no `unit_id`. A quick button becomes
  `{label, ingredient}`, or `{label}` without a food.
- **Goals:** the latest goal set becomes `goals`. A 0.2 goal has no direction: kcal, fat and
  carbs go to `at_most`; protein, fiber and water go to `at_least`.
- **Other fields** become snake_case (`consumedAt` becomes `consumed_at`).
- **Recipes:** the script stops.

The script has a test.
