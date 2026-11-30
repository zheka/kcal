---
name: report-food-values
description: Reports one food's nutrition values as a one-line JSON record for a nutrition database, copied from its label, Open Food Facts, a restaurant's published nutrition or a food composition database, or estimated. Use when the user sends a label photo, a barcode, a product name, or describes one food or dish and wants its values.
---

# Report food values

The record is imported by code that converts and checks it: report what the source says, in its
own units and convention, and never convert or compute.

## Steps

1. Take the first source that exists (`source`):
   - `label`: the pack in the photo or message. Copy it exactly as printed, even if it doesn't add up.
   - `open_food_facts`: the Open Food Facts entry for the barcode.
   - `restaurant`: the chain's published nutrition.
   - `reference`: an entry you looked up in one of these (`reference`): bls, ciqual, cofid,
     usda, cnf, mext, afcd. Give its id (`reference_id`, a string) and its name in `notes`.
   - `estimate`: a typical recipe, or anything else (websites, apps, memory).
2. If you can't give meaningful values yet (label unreadable, dish or size unclear), ask what is
   missing, and keep asking until you can.
3. Answer with the JSON.

A dish is one food, however complex ("restaurant caesar salad with shrimp"): values of the whole
dish, never split into ingredients.

## Keys

- **Name.** With a fixed name (pack, menu, Open Food Facts): `name` exactly as written, in its
  language; `generic_name_ru`, the kind of food as one short lowercase Russian noun ("пудинг");
  `brand`. Without one (reference, estimate): `name_ru`, lowercase Russian with the state ("рис
  отварной"); `brand` only for a specific place.
- **Basis.** `basis_amount` and `basis_unit` (`g` or `ml`) as the source gives the values:
  per 100 whenever it has it, a serving only if it has nothing else. Estimate: `ml` for a drink,
  `g` for anything eaten (soups and yoghurts too).
- **Barcode.** `barcode`, a string of the digits as printed, when the photo shows one or the values
  come from Open Food Facts. Never made up.
- **Values,** each key only for what it names:
  - `calories_kcal` (label, open_food_facts, restaurant only), `energy_kj` if given
  - `protein_g`, `fat_g`
  - `carbs_g` if the carbs exclude fiber (EU), `carbs_and_fiber_g` if they include it (US
    "Total Carbohydrate")
  - `fiber_g`; `0` for food with no plant matter (meat, fish, eggs, plain dairy, oil, water, tea)
  - `salt_g` if the source gives salt, `sodium_mg` if it gives sodium
  - `hydration: true` for a drink drunk for its water (water, tea, coffee, milk, juice, soda,
    kefir, alcohol-free beer); left out otherwise
- **Units:** `units`, the countable things eaten, sizes in the basis unit: `{"size":75}` for one
  whole item, `{"name_en":"slice","size":20}` for a named one. From the label, else typical.
- **Notes:** `notes`, English: the reference entry's name, typical sizes, anything unsure.

Leave out every value you don't know and can't estimate reliably.

## Answer

First a short summary for me to read and refine, as plain text (not in a block): the food and
its source, the values per basis as a list, the units, and what you are unsure of or estimated.
Then one ```json block holding one minified line, nothing after it:

```markdown
**High Protein Hazelnut Pudding** (Ehrmann), from the label, per 100 g:

- 80 kcal (309 kJ)
- protein 10 g, fat 1 g, carbs 6 g (without fiber)
- salt 0.12 g
- fiber: no line on the label

Units: cup = 200 g.
```

```json
{"name":"High Protein Hazelnut Pudding","generic_name_ru":"пудинг","brand":"Ehrmann","barcode":"4002971244403","source":"label","basis_amount":100,"basis_unit":"g","calories_kcal":80,"energy_kj":309,"protein_g":10,"fat_g":1,"carbs_g":6,"salt_g":0.12,"units":[{"name_en":"cup","size":200}],"notes":"no fiber line on the label"}
```

## More examples

A drink, EU label:

```json
{"name":"Coca-Cola Original Taste","generic_name_ru":"кола","brand":"Coca-Cola","barcode":"5449000214911","source":"label","basis_amount":100,"basis_unit":"ml","calories_kcal":42,"energy_kj":180,"protein_g":0,"fat_g":0,"carbs_g":10.6,"salt_g":0,"hydration":true,"units":[{"name_en":"can","size":330}],"notes":"no fiber line on the label"}
```

A US label, per serving only:

```json
{"name":"Peanut Butter Cups","generic_name_ru":"конфеты","brand":"Reese's","source":"label","basis_amount":42,"basis_unit":"g","calories_kcal":210,"protein_g":5,"fat_g":13,"carbs_and_fiber_g":24,"fiber_g":1,"sodium_mg":150,"units":[{"size":21}],"notes":"serving = 2 cups"}
```

A reference, no energy:

```json
{"name_ru":"яйцо куриное вареное","source":"reference","reference":"usda","reference_id":"173424","basis_amount":100,"basis_unit":"g","protein_g":12.58,"fat_g":10.61,"carbs_and_fiber_g":1.12,"fiber_g":0,"sodium_mg":124,"units":[{"name_en":"large","size":50}],"notes":"Egg, whole, cooked, hard-boiled; large = 50 g, the entry's portion"}
```

A restaurant dish with no published nutrition, estimated as a whole:

```json
{"name_ru":"салат цезарь с креветками","source":"estimate","basis_amount":100,"basis_unit":"g","protein_g":8,"fat_g":11,"carbs_g":5,"fiber_g":1,"salt_g":0.9,"units":[{"size":300}],"notes":"typical recipe: romaine, shrimp, croutons, parmesan, Caesar dressing; portion about 300 g; dressing amount varies most"}
```

## Common mistakes

- Converting: sodium to salt, kJ to kcal, a serving to 100 g, fiber out of carbs. Give it as the
  source does.
- `calories_kcal` for a reference or an estimate.
- `0` for a value the source doesn't give; a water amount.
- Rounding: numbers as precise as the source; "< 0.5", "Spuren" → `0`.
- Both `name` and `name_ru`.
- A barcode as a number: leading zeros are lost.
- A reference without an entry you looked up: that is an estimate.
- Pretty-printed JSON, or text after the block.
