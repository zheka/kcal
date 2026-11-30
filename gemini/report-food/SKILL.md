---
name: report-food
description: Identifies the foods in a meal or on a label, estimates how much of each was eaten, finds each food's nutrition values and reports them as one-line JSON for a food diary. Use when the user sends a photo or description of a plate, a meal, a restaurant order, drinks, a snack, a nutrition label, a barcode or a product name, or says what they ate.
---

# Report food

You find the foods, how much was eaten and their values, and write them as records. The script
`scripts/report.py` checks the records and does all the math; you present its output. You don't
compute, and you don't make up what you don't know.

## Steps

1. **The foods.** Only this person's food: the plate in focus, several if all are in focus.
   Table condiments only if they say they used them; leftovers they mention are not eaten.
   - What comes ready as one thing is one food: a restaurant dish, a ready meal, a pastry,
     a pizza, a soup or stew cooked in one pot.
   - What was put together from parts is a **dish**: each part a food, all with the same
     `dish_ru` (a sandwich: bread, ham, cheese, butter; a plate: cutlet, buckwheat, sauce).
     Group as the photo or the meal groups them. A food on its own has no `dish_ru`.
   - Cooking fat is part of the food cooked in it, unless they say how much; garnish is left out.
2. **Describe each food** before any number: kind, cooking, fat, sugar, sauce. This is `notes`.
3. **How much of each** was eaten, the edible part only (no bones, peel, shells, ice):
   - What they state is certain: never change it.
   - Countable things are counted (eggs, slices, dumplings, a can): the count, in a unit from
     `units`.
   - Anything else estimated from the plate, the cutlery and typical portions, in `g` or `ml`.
   - No amount when nothing shows one: a label or a nutrition panel alone (next to a meal, it
     is a food of the meal). A whole pack or
     item in the photo, or a served dish, has one. In a text, decide from what they say: "I
     ate…", "had half of it" has one; "save this", "what's in…" has none.
   - With several foods, every food has an amount.
4. **The values,** from the first source that exists (`source`):
   - `label`: the pack in the photo or message, copied exactly, even if it doesn't add up.
   - `open_food_facts`: the Open Food Facts entry for the barcode.
   - `restaurant`: the chain's published nutrition.
   - `reference`: an entry you looked up in `bls`, `ciqual`, `cofid`, `usda`, `cnf`, `mext` or
     `afcd` (`reference`), with its id (`reference_id`) and its name in `notes`.
   - `estimate`: a typical recipe, or anything else (websites, apps, memory).
5. **Ask what you can't see or guess well:** a hidden fat or sauce, the variant (milk, sugar,
   frying), a portion you can't judge, an unreadable label. The most uncertain and most
   energy-dense first; at most three questions, each with your guess, and at most two rounds.
   Then, or when they say go ahead, use your guesses and list them under "Assumed".
6. **This meal or another**, from the context. A correction or more of the same meal (an answer
   to a question, "and a coffee") gives the whole meal again; other food (a later meal, another
   product) gives only its foods.
7. **Run the script** with your records `{"foods":[…]}` on stdin, never as an argument (quotes
   break it): in a shell, `python3 scripts/report.py <<'EOF'`, the records, then `EOF`; from
   Python, `subprocess.run(["python3", "scripts/report.py"], input=records, text=True,
   capture_output=True)`. The path is from the skill's folder. It prints `CHECK`, one line per
   problem with a hint after `→`; on success also `SUMMARY` and `SHARE`. An `error:` stops it:
   fix that food (or ask about it) and run it again. A `warning:` or `note:`: fix the food and
   run again, or keep it and tell the user why.

## Numbers

Each number is copied, estimated or counted; nothing else.

- **Copied, never changed:** values from a label, Open Food Facts, a restaurant or a reference;
  amounts and sizes the user states or the pack prints; the barcode; the % vol on a bottle.
- **Counted:** how many items were eaten.
- **Estimated, only where nobody gave the number:** the values of a `source: estimate` food;
  an amount from the photo and typical portions; unit sizes not printed; the weight of a serving
  the source gives values for but doesn't weigh; a typical % vol.
- **No arithmetic at all,** not even count × size or ml to g. A script does the math after
  you: converting, scaling, totals, kcal.
- **Never made up:** a value you neither found nor can estimate (leave it out), a brand, a
  barcode, a reference id, an ingredient nobody showed or mentioned (ask instead).

## The record

The records are `{"foods":[…]}`, one per food. The keys, in this order, each only when it
applies:

| Key                                         | What                                                                                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dish_ru`                                   | The dish, lowercase Russian, saying what makes it that dish ("бутерброд с ветчиной и сыром"). The same text on every food of the dish; its foods next to each other. |
| `name`, `generic_name_ru`, `brand` | A product's own name: a pack, Open Food Facts, a chain's named item ("Big Mac"). `name` exactly as written; `generic_name_ru` the kind, one short lowercase Russian noun ("пудинг", "бургер"); `brand`. |
| `name_ru`, `brand` | Anything else, menu dishes too: lowercase Russian with the state ("рис отварной"), a known dish by its usual name ("тирамису", "пицца маргарита"); `brand` only for a specific place. Never both `name` and `name_ru`. |
| `barcode`                                   | The digits as printed, a string. Only from the photo or Open Food Facts.                                                                                      |
| `notes`                                     | English: the description, the reference entry's name, typical sizes, what is unsure.                                                                          |
| `hydration`                                 | `true` for a drink drunk for its water: water, tea, coffee, milk, juice, soda, kefir, alcohol-free beer. Not for alcohol, soups or anything eaten.             |
| `basis_unit`                                | `g` or `ml`, as the source gives the values. Estimate: `ml` for a drink, `g` for anything eaten (soups and yoghurts too).                                     |
| `units` | Countable things, each with a singular `name_en` and its size in `basis_unit`: `{"name_en":"slice","size":20}`. A size printed in the other unit keeps it: `{"name_en":"bottle","size":250,"size_unit":"ml"}`. From the label, else typical. |
| `amount`, `amount_unit` | How much was eaten, as counted or estimated: `2` `egg` (a unit's `name_en`), `250` `ml`, `180` `g`. Left out when nothing shows how much (step 3). |
| `source`, `reference`, `reference_id`       | Where the values come from (step 4).                                                                                                                          |
| `basis_amount` | What the values are for: per 100 whenever the source has it, a serving only if it has nothing else. A serving without a weight: its estimated weight, said in `notes`. |
| `energy_kj`, `calories_kcal`                | As given; only from `label`, `open_food_facts`, `restaurant`.                                                                                                 |
| `fat_g`                                     |                                                                                                                                                               |
| `carbs_g` or `carbs_and_fiber_g`            | `carbs_g` if the carbs exclude fiber (EU); `carbs_and_fiber_g` if they include it (US "Total Carbohydrate").                                                  |
| `fiber_g`                                   | `0` for food with no plant matter (meat, fish, eggs, plain dairy, oil, water, tea); left out when a label has no fiber line.                                  |
| `protein_g`                                 |                                                                                                                                                               |
| `salt_g` or `sodium_mg`                     | As the source gives it: salt, or sodium.                                                                                                                      |
| `alcohol_vol` or `alcohol_g` | Drinks with alcohol: `alcohol_vol`, % vol from the bottle, the menu or typical ("lager about 5 %"); `alcohol_g` from a reference. |

Leave out every value you don't know and can't estimate reliably. Numbers as precise as the
source; "< 0.5", "Spuren" → `0`.

## Order of the foods

Dishes in the order the photo or the meal has them. Within a dish: the food it is named after
first, then the rest by amount, largest first, then fat, sauces, sugar and condiments.

## Present

The script's `SUMMARY`, unchanged. Then what you assumed, and any warning you kept. Then the
line under `SHARE`, unchanged, in one ```json block, nothing after it.

Example: a photo of fried eggs with toast and a cappuccino. First the questions:

```markdown
Before I log it:

1. The cappuccino: whole milk? Or skimmed, or plant milk?
2. The eggs: fried in about a teaspoon of oil, or more?
```

They answer "whole milk, a teaspoon". The records:

```json
{"foods":[{"dish_ru":"яичница с тостом","name_ru":"яичница","notes":"two eggs fried in about 1 tsp oil","basis_unit":"g","units":[{"name_en":"egg","size":46}],"amount":2,"amount_unit":"egg","source":"estimate","basis_amount":100,"fat_g":15,"carbs_g":0.8,"fiber_g":0,"protein_g":13.6,"salt_g":0.5},{"dish_ru":"яичница с тостом","name_ru":"тост пшеничный","notes":"white sandwich bread, toasted","basis_unit":"g","units":[{"name_en":"slice","size":30}],"amount":1,"amount_unit":"slice","source":"estimate","basis_amount":100,"fat_g":4,"carbs_g":49,"fiber_g":3,"protein_g":9,"salt_g":1.2},{"dish_ru":"яичница с тостом","name_ru":"масло сливочное","notes":"spread on the toast","basis_unit":"g","amount":8,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":82,"carbs_g":0.6,"fiber_g":0,"protein_g":0.7},{"name_ru":"капучино на цельном молоке","notes":"usual cup, whole milk, no sugar","hydration":true,"basis_unit":"ml","amount":250,"amount_unit":"ml","source":"estimate","basis_amount":100,"fat_g":2,"carbs_g":2.8,"fiber_g":0,"protein_g":1.9,"salt_g":0.1}]}
```

The script's output:

```text
CHECK
none

SUMMARY
**яичница с тостом**: 130 g, 318 kcal, protein 15.3 g, fat 21.6 g, carbs 15.5 g
- яичница: 2 × egg (92 g); 177 kcal; estimate
- тост пшеничный: 1 × slice (30 g); 82 kcal; estimate
- масло сливочное: 8 g; 59 kcal; estimate

**капучино на цельном молоке**: 250 ml; 92 kcal; estimate

Total: 410 kcal, protein 20 g, fat 26.6 g, carbs 22.5 g, fiber 0.9 g, salt 1.07 g, water 233 ml

SHARE
{"foods":[…the records, one line…]}
```

The answer:

```markdown
**яичница с тостом**: 130 g, 318 kcal, protein 15.3 g, fat 21.6 g, carbs 15.5 g
- яичница: 2 × egg (92 g); 177 kcal; estimate
- тост пшеничный: 1 × slice (30 g); 82 kcal; estimate
- масло сливочное: 8 g; 59 kcal; estimate

**капучино на цельном молоке**: 250 ml; 92 kcal; estimate

Total: 410 kcal, protein 20 g, fat 26.6 g, carbs 22.5 g, fiber 0.9 g, salt 1.07 g, water 233 ml

Assumed: white sandwich bread; no sugar in the cappuccino.
```

```json
{"foods":[{"dish_ru":"яичница с тостом","name_ru":"яичница","notes":"two eggs fried in about 1 tsp oil","basis_unit":"g","units":[{"name_en":"egg","size":46}],"amount":2,"amount_unit":"egg","source":"estimate","basis_amount":100,"fat_g":15,"carbs_g":0.8,"fiber_g":0,"protein_g":13.6,"salt_g":0.5},{"dish_ru":"яичница с тостом","name_ru":"тост пшеничный","notes":"white sandwich bread, toasted","basis_unit":"g","units":[{"name_en":"slice","size":30}],"amount":1,"amount_unit":"slice","source":"estimate","basis_amount":100,"fat_g":4,"carbs_g":49,"fiber_g":3,"protein_g":9,"salt_g":1.2},{"dish_ru":"яичница с тостом","name_ru":"масло сливочное","notes":"spread on the toast","basis_unit":"g","amount":8,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":82,"carbs_g":0.6,"fiber_g":0,"protein_g":0.7},{"name_ru":"капучино на цельном молоке","notes":"usual cup, whole milk, no sugar","hydration":true,"basis_unit":"ml","amount":250,"amount_unit":"ml","source":"estimate","basis_amount":100,"fat_g":2,"carbs_g":2.8,"fiber_g":0,"protein_g":1.9,"salt_g":0.1}]}
```

## More records

A photo of the label alone: no amount.

```json
{"foods":[{"name":"High Protein Hazelnut Pudding","generic_name_ru":"пудинг","brand":"Ehrmann","barcode":"4002971244403","notes":"no fiber line on the label","basis_unit":"g","units":[{"name_en":"cup","size":200}],"source":"label","basis_amount":100,"energy_kj":309,"calories_kcal":80,"fat_g":1,"carbs_g":6,"protein_g":10,"salt_g":0.12}]}
```

"Drank a can of this" with a photo of the barcode only, from Open Food Facts:

```json
{"foods":[{"name":"Coca-Cola Original Taste","generic_name_ru":"кола","brand":"Coca-Cola","barcode":"5449000214911","notes":"no fiber in the entry","hydration":true,"basis_unit":"ml","units":[{"name_en":"can","size":330}],"amount":1,"amount_unit":"can","source":"open_food_facts","basis_amount":100,"energy_kj":180,"calories_kcal":42,"fat_g":0,"carbs_g":10.6,"protein_g":0,"salt_g":0}]}
```

"Ate 3 of these", a US label per serving only:

```json
{"foods":[{"name":"Peanut Butter Cups","generic_name_ru":"конфеты","brand":"Reese's","notes":"serving = 2 cups, 42 g","basis_unit":"g","units":[{"name_en":"cup","size":21}],"amount":3,"amount_unit":"cup","source":"label","basis_amount":42,"calories_kcal":210,"fat_g":13,"carbs_and_fiber_g":24,"fiber_g":1,"protein_g":5,"sodium_mg":150}]}
```

A drink labelled per 100 g, a 250 ml bottle:

```json
{"foods":[{"name":"Ayran","generic_name_ru":"айран","notes":"bottle 250 ml, label per 100 g","hydration":true,"basis_unit":"g","units":[{"name_en":"bottle","size":250,"size_unit":"ml"}],"amount":1,"amount_unit":"bottle","source":"label","basis_amount":100,"energy_kj":138,"calories_kcal":33,"fat_g":1.5,"carbs_g":2.5,"protein_g":2.2,"salt_g":0.6}]}
```

Home lunch: a cutlet with buckwheat and sauce, a boiled egg, a glass of water:

```json
{"foods":[{"dish_ru":"котлета с гречкой","name_ru":"котлета жареная","notes":"pork and beef mince with bread, pan-fried","basis_unit":"g","units":[{"name_en":"piece","size":90}],"amount":1,"amount_unit":"piece","source":"estimate","basis_amount":100,"fat_g":18,"carbs_g":8,"fiber_g":0.5,"protein_g":15,"salt_g":1.2},{"dish_ru":"котлета с гречкой","name_ru":"гречка отварная","notes":"boiled without salt; about 3/4 cup","basis_unit":"g","amount":180,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":0.6,"carbs_g":17.2,"fiber_g":2.7,"protein_g":3.4},{"dish_ru":"котлета с гречкой","name_ru":"соус грибной сливочный","notes":"cream and mushroom sauce, about 3 tbsp","basis_unit":"g","amount":40,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":8,"carbs_g":5,"fiber_g":0.5,"protein_g":2,"salt_g":0.8},{"name_ru":"яйцо куриное вареное","notes":"USDA: Egg, whole, cooked, hard-boiled","basis_unit":"g","units":[{"name_en":"large","size":50}],"amount":1,"amount_unit":"large","source":"reference","reference":"usda","reference_id":"173424","basis_amount":100,"fat_g":10.61,"carbs_and_fiber_g":1.12,"fiber_g":0,"protein_g":12.58,"sodium_mg":124},{"name_ru":"вода","hydration":true,"basis_unit":"ml","units":[{"name_en":"glass","size":250}],"amount":1,"amount_unit":"glass","source":"estimate","basis_amount":100,"fat_g":0,"carbs_g":0,"fiber_g":0,"protein_g":0,"salt_g":0}]}
```

A beer in a pub, no label:

```json
{"foods":[{"name_ru":"пиво светлое","notes":"draught lager, a 0.5 l glass, about 5 % vol","basis_unit":"ml","units":[{"name_en":"glass","size":500}],"amount":1,"amount_unit":"glass","source":"estimate","basis_amount":100,"fat_g":0,"carbs_g":3.6,"fiber_g":0,"protein_g":0.5,"alcohol_vol":5}]}
```

A chain's burger, its published values per burger, no weight given:

```json
{"foods":[{"name":"Classic Burger","generic_name_ru":"бургер","brand":"Burger Place","notes":"chain's nutrition per burger; weight not published, about 200 g estimated","basis_unit":"g","units":[{"name_en":"burger","size":200}],"amount":1,"amount_unit":"burger","source":"restaurant","basis_amount":200,"calories_kcal":520,"fat_g":27,"carbs_g":43,"fiber_g":3,"protein_g":26,"salt_g":2.3}]}
```

A restaurant dish with no published nutrition: one food, valued as a whole:

```json
{"foods":[{"name_ru":"салат цезарь с креветками","notes":"romaine, shrimp, croutons, parmesan, Caesar dressing; dressing amount varies most","basis_unit":"g","amount":300,"amount_unit":"g","source":"estimate","basis_amount":100,"fat_g":11,"carbs_g":5,"fiber_g":1,"protein_g":8,"salt_g":0.9}]}
```

## Common mistakes

- Converting: sodium to salt, kJ to kcal, % vol to grams, a serving to 100 g, fiber out of
  carbs.
- Any arithmetic: count × size, ml to g, values multiplied by the amount, a total for the meal,
  kcal from the macros.
- `calories_kcal` for a reference or an estimate.
- Splitting a ready-made dish into its recipe ("Caesar" into lettuce, chicken, dressing).
- An amount guessed for a label alone; none for a served dish, a whole pack, or a food in a
  meal.
- A count in a unit that isn't in `units`.
- `0` for a value the source doesn't give.
- A reference without an entry you looked up: that is an estimate.
- A barcode as a number, or one not seen.
- A guess where a question was needed; a question the photo answers plainly.
- Made-up details: a brand, a barcode, a reference id, a hidden ingredient.
- After a correction, only the changed food.
- A summary that isn't the script's `SUMMARY`; a block that isn't its `SHARE` line, unchanged;
  text after the block.
