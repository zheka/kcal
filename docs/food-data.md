# Food data: how a food's values are defined, obtained and checked

One set of rules for every food in kcal, whoever enters it: me by hand, Gemini from a photo,
Claude fixing a backup.

**The principle: a source reports what it sees; the app converts and checks.** A source copies
values as its label, menu or database gives them, in their units, and names each key exactly.
The key itself is the hint (`sodium_mg`, `carbs_and_fiber_g`): the app turns it into the
standard below and runs the checks. Conversions live in tested code, not in a prompt that drifts.

Status (2026-11-30): a food record (below) shared as JSON opens a food form; the checks run on
every food. A food has no source or note yet: they are not kept.

## The standard: the EU label

What the app stores (Regulation (EU) No 1169/2011):

- **Carbs exclude fiber.** Carbs are sugars, starch and polyols; fiber is a value of its own.
- **Energy factors:** protein 4 kcal/g, carbs 4, fat 9, fiber 2, alcohol 7. Polyols (2.4) have
  no field: they stay inside carbs. The rest of the EU's list (erythritol, organic acids,
  salatrims) has no field either: they come with labels that print kcal, or are too small to
  matter. Alcohol is the one that matters without a label: drinks over 1.2 % need no nutrition
  table, and a bar's drink has none.
- **Alcohol** is stored in g per 100 of the base: a day's total and a goal are in grams (a
  standard drink is 10 g). **The food form takes % vol for a food of ml**, as a bottle prints
  it, and turns it into g (× 0.789, the same per any amount); a food of g takes g. Open Food
  Facts gives % vol too.
- **Salt, not sodium:** salt = sodium × 2.5.
- **Water only from drinks the source marks as hydration**, by their water content. Water in
  food doesn't count: the goal is hydration, and only a drink's amount says it reliably.
- **Unknown is empty, not zero.** A value the source doesn't give stays empty, and a day's total
  shows `≥`. Better honest than guessed. **Except kcal:** a food without it is useless, so it is
  required.

## Sources

A fixed list. The first that exists for a food wins; a lower one never overrides a higher one.

| `source`          | What it is                                                          |
| ----------------- | ------------------------------------------------------------------- |
| `label`           | the pack in hand, photographed or read out                          |
| `open_food_facts` | the Open Food Facts entry for the barcode                           |
| `restaurant`      | a chain's published nutrition (menu, website)                       |
| `reference`       | an official food composition database, from [the list](#references) |
| `estimate`        | a typical recipe, and anything not above (websites, other apps)     |

- **The pack is the authority.** Its values are copied as printed, even when they don't add up.
  Open Food Facts is crowd-sourced: its typos are real (kcal, kJ, salt).
- **A reference** describes a generic food from lab analyses: fruit, vegetables, plain meat,
  eggs, rice. The state matters (raw, boiled, grilled are different entries). It **needs its
  entry** (`reference_id`), so anyone can open it; without it, the food is an `estimate`. A
  value recalled from memory, not looked up, has no entry.

### References

A reference is published by a government agency or its national institute, from lab analyses,
with an id for each entry. Only these; any other database is an `estimate` until it is added
here.

| `reference` | Database                                     | Country   | Agency                      |
| ----------- | -------------------------------------------- | --------- | --------------------------- |
| `bls`       | Bundeslebensmittelschlüssel                  | Germany   | Max Rubner-Institut         |
| `ciqual`    | Ciqual                                       | France    | ANSES                       |
| `cofid`     | Composition of Foods Integrated Dataset      | UK        | Public Health England / FSA |
| `usda`      | FoodData Central                             | US        | USDA                        |
| `cnf`       | Canadian Nutrient File                       | Canada    | Health Canada               |
| `mext`      | Standard Tables of Food Composition in Japan | Japan     | MEXT                        |
| `afcd`      | Australian Food Composition Database         | Australia | FSANZ                       |

The app knows nothing of a database's conventions (whether its carbs include fiber, salt or
sodium): the source gives the keys that say it, and leaves the others out.

## The record

One food per record, as JSON. Keys the app doesn't know are ignored, so a source may say more;
a key it knows with a value that isn't a number makes the record unusable.

### Names

The key says who wrote the text: no suffix for text copied from a fixed source, a language
suffix for text the source wrote itself.

| Key               | Rule                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `name`            | The original name, copied exactly from the pack, the menu or Open Food Facts, in its language.       |
| `generic_name_ru` | With `name`: the kind of food, a short Russian noun, lowercase: `пудинг`, not «пудинг со вкусом…».   |
| `name_ru`         | When there is no fixed name (references, estimates): the food in Russian, lowercase, with its state. |
| `brand`           | The brand from the pack, the chain, or the place (a bakery). Optional.                               |

A food has `name` or `name_ru`, never both. The stored name is `generic_name_ru name (brand)`,
or `name_ru (brand)`: «пудинг High Protein Hazelnut Pudding (Ehrmann)», «пончик (Dalton's
bakery)». The Russian word is there for search: typing «пудинг» finds every pudding, whatever
the pack calls it. A food already in the library keeps its own name.

### Basis, barcode, units

| Key            | Rule                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `basis_amount` | The amount the values are given for: per 100 whenever the source has it, else a serving.                                                    |
| `basis_unit`   | `g` or `ml`, as the source gives it; an estimate: `ml` for a drink, `g` for anything eaten.                                                 |
| `barcode`      | The digits as printed, a string (leading zeros count). Optional.                                                                            |
| `units`        | The countable things eaten, sizes in the basis unit: `{"size": 75}` for one whole item, `{"name_en": "slice", "size": 20}` for a named one. |

A unit's size comes from the label ("1 Becher = 200 g", "5 Stück à 50 g" → 50), else it is
typical. A serving is a unit only when it is counted ("30 g cereal" isn't).

### Values

Each key is one quantity in one unit, as the source gives it. When a value comes in more than one
way, the first that exists wins:

| The app stores | From, first that exists                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| kcal           | `calories_kcal`; `energy_kj` / 4.184; 4×protein + 4×carbs + 9×fat + 2×fiber + 7×alcohol (none given: 0)       |
| protein, fat   | `protein_g`, `fat_g`                                                                                          |
| carbs          | `carbs_g` (EU: without fiber); `carbs_and_fiber_g` − `fiber_g` (US "Total Carbohydrate"); `carbs_and_fiber_g` |
| fiber          | `fiber_g`                                                                                                     |
| salt           | `salt_g`; `sodium_mg` × 2.5 / 1000                                                                            |
| alcohol        | `alcohol_g`; `alcohol_vol` (% vol) × 0.789 (g per 100 ml; per 100 g of a drink, the same)                     |
| water          | with `hydration: true`: the amount − (protein + fat + carbs + fiber + salt)                                   |

Then everything is per 100 of the base.

- **Energy for `reference` and `estimate` is left out:** the app computes it from the macros.
  References use their own factors; one rule for all keeps the numbers comparable.
- **Water: the source decides, the app computes.** `hydration: true` for a drink drunk for its
  water: water, tea, coffee, milk, juice, soda, kefir, alcohol-free beer. Left out for alcohol,
  soups, anything eaten with a spoon, and all food. Water, tea, black coffee come out at about
  100 per 100 ml; milk 3.5 % at 88; cola at 89.
- **Fiber:** as the source gives it; no fiber line → left out, never guessed. A food with no
  plant matter (meat, fish, eggs, plain dairy, oil, water, tea) → `0`.
- **Salt:** as the source gives it. Salt added in cooking, amount unknown → left out.
- **Alcohol:** `alcohol_vol` from a bottle, a menu or a typical value ("lager about 5 %"),
  `alcohol_g` from a reference. Left out for drinks without alcohol. A drink over 0.5 % vol
  gets no water, even with `hydration: true`.
- **`< 0.5`, `< 0.1`, `Spuren`** → `0`. **Numbers** as precise as the source, never rounded.

### Source and notes

| Key            | Rule                                                            |
| -------------- | --------------------------------------------------------------- |
| `source`       | One of [the list](#sources).                                    |
| `reference`    | With `source: reference`: one of [the list](#references).       |
| `reference_id` | With `source: reference`: the entry's id, as a string.          |
| `notes`        | English: the entry's name, typical unit sizes, anything unsure. |

Later a food keeps them, with links, and a note of each conversion made
(`per 42 g → per 100 g; sodium 150 mg → salt 0.375 g`).

### Example

```json
{
  "name": "High Protein Hazelnut Pudding",
  "generic_name_ru": "пудинг",
  "brand": "Ehrmann",
  "barcode": "4002971244403",
  "source": "label",
  "basis_amount": 100,
  "basis_unit": "g",
  "calories_kcal": 80,
  "energy_kj": 309,
  "protein_g": 10,
  "fat_g": 1,
  "carbs_g": 6,
  "salt_g": 0.12,
  "units": [{ "name_en": "cup", "size": 200 }],
  "notes": "no fiber line on the label"
}
```

## Checks

The same for every food, typed or shared, on the values per 100 after converting. Two numbers
**agree** when they are apart by no more than 10 % of the larger or 15 kcal, whichever is more:
real labels pass (on the real data at most 8.8 % or 11.4 kcal apart), typos don't.

An **error** means the food can't be saved (a shared one fails):

1. **No kcal,** given or computed.
2. **Mass:** protein + fat + carbs + fiber + salt + alcohol over 110 g per 100 g (grams only: a syrup
   can weigh more than 100 g per 100 ml).
3. **More fiber than carbs with fiber.**
4. **Alcohol over 100 % vol** (a food of ml; for a food of g, the mass check covers it).

A **warning** is shown and the food saves all the same:

5. **kcal against the macros** don't agree. Sweeteners such as erythritol (near 0) are not in
   the macros, nor is alcohol when the label doesn't give it, so a real label can miss; a pack's values stay as printed.
6. **Salt over 5 g per 100 g:** plausible only for salt, stock, soy sauce, cured fish or ham.
