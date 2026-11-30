# Food data: how a food's values are defined, obtained and checked

One set of rules for every food in kcal, whoever enters it: me by hand, Gemini from a photo,
Claude fixing a backup.

**The principle: a source reports what it sees; the app converts and checks.** A source copies
values as its label, menu or database gives them, in their units, and names each key exactly.
The key itself is the hint (`sodium_mg`, `carbs_and_fiber_g`): the app turns it into the
standard below, writes what it did into the food's note, and runs the checks. Conversions live in
tested code, not in a prompt that drifts.

Status (2026-11-30): agreed; not built. The app today reads the older shared-food YAML
([share-target.md](share-target.md#a-shared-food): `basis: per_100g`, `piece_size`); this format
replaces it. Salt is in the model (`salt_g`, format 0.3.1); still needed: the food's source (with its reference) and note.

## The standard: the EU label

What the app stores (Regulation (EU) No 1169/2011):

- **Carbs exclude fiber.** Carbs are sugars, starch and polyols; fiber is a value of its own.
- **Energy factors:** protein 4 kcal/g, carbs 4, fat 9, fiber 2. Polyols (2.4) have no field:
  they stay inside carbs.
- **Salt, not sodium:** salt = sodium × 2.5.
- **Water only from drinks the source marks as hydration**, by their water content. Water in
  food doesn't count: the goal is hydration, and only a drink's amount says it reliably.
- **Unknown is empty, not zero.** A value the source doesn't give stays empty, and a day's total
  shows `≥`. Better honest than guessed.

## Sources

A fixed list. The first that exists for a food wins; a lower one never overrides a higher one.

| `source`          | What it is                                                          | Failed check                     |
| ----------------- | ------------------------------------------------------------------- | -------------------------------- |
| `label`           | the pack in hand, photographed or read out                          | reported; values kept as printed |
| `open_food_facts` | the Open Food Facts entry for the barcode                           | reported; the pack decides later |
| `restaurant`      | a chain's published nutrition (menu, website)                       | reported; values kept            |
| `reference`       | an official food composition database, from [the list](#references) | the values are wrong: fixed      |
| `estimate`        | a typical recipe, and anything not above (websites, other apps)     | the values are wrong: fixed      |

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

## The YAML

One block per food. Keys not listed are an error, not ignored: a misspelt key would otherwise
lose a value silently.

### Names

The key says who wrote the text: no suffix for text copied from a fixed source, a language
suffix for text the source wrote itself.

| Key               | Rule                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `name`            | The original name, copied exactly from the pack, the menu or Open Food Facts, in its language.               |
| `generic_name_ru` | With `name`, required: the kind of food, a short Russian noun, lowercase: `пудинг`, not «пудинг со вкусом…». |
| `name_ru`         | When there is no fixed name (references, estimates): the food in Russian, lowercase, with its state.         |
| `brand`           | The brand from the pack, the chain, or the place (a bakery). Optional.                                       |

A food has `name` or `name_ru`, never both. The stored name:

| Source     | YAML                                                                               | Stored name                                    |
| ---------- | ---------------------------------------------------------------------------------- | ---------------------------------------------- |
| pack       | `name: High Protein Hazelnut Pudding`, `generic_name_ru: пудинг`, `brand: Ehrmann` | пудинг High Protein Hazelnut Pudding (Ehrmann) |
| restaurant | `name: Crunchy Chicken`, `generic_name_ru: бургер`, `brand: Burgerme`              | бургер Crunchy Chicken (Burgerme)              |
| reference  | `name_ru: яйцо куриное вареное`                                                    | яйцо куриное вареное                           |
| estimate   | `name_ru: пончик`, `brand: Dalton's bakery`                                        | пончик (Dalton's bakery)                       |

The Russian word is there for search: typing «пудинг» finds every pudding, whatever the pack
calls it.

### The basis

| Key            | Rule                                 |
| -------------- | ------------------------------------ |
| `basis_amount` | The amount the values are given for. |
| `basis_unit`   | `g` or `ml`, as the source gives it. |

- **Per 100 g or 100 ml whenever the source has it.** EU labels give per 100 and often per
  portion too: use per 100.
- **A serving only when the source gives nothing else** (US labels, menus): e.g. `42` `g`.
  The app scales to per 100.
- With no basis in the source (an estimate): `ml` for a drink, `g` for anything else (soups and
  yoghurts are eaten: `g`).

### Values

Each key is one quantity in one unit.

| Key                 | What it is                                                                        | The app stores                                                                         |
| ------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `calories_kcal`     | energy in kcal, as given. **Only from `label`, `open_food_facts`, `restaurant`.** | kcal as given                                                                          |
| `energy_kj`         | energy in kJ, as given; with or without kcal                                      | kcal = kJ / 4.184 if no kcal; else for the check                                       |
| `protein_g`         | protein                                                                           | as given                                                                               |
| `fat_g`             | fat                                                                               | as given                                                                               |
| `carbs_g`           | carbs without fiber (EU labels)                                                   | as given                                                                               |
| `carbs_and_fiber_g` | carbs that include fiber (US labels: "Total Carbohydrate")                        | carbs = this − fiber; no fiber given → this, and the note says carbs may include fiber |
| `fiber_g`           | fiber                                                                             | as given                                                                               |
| `salt_g`            | salt                                                                              | as given                                                                               |
| `sodium_mg`         | sodium in mg (US and other labels, many references)                               | salt = mg × 2.5 / 1000                                                                 |
| `hydration`         | `true`: a drink drunk for its water. Otherwise left out.                          | water, computed                                                                        |

- **kcal for `reference` and `estimate` is left out:** the app computes it as
  4×protein + 4×carbs + 9×fat + 2×fiber, rounded to a whole number. References compute energy
  with their own factors; one rule for all keeps the numbers comparable.
- **Water: the source decides, the app computes.** `hydration: true` for a drink drunk for its
  water: water, tea, coffee, milk, juice, soda, kefir, alcohol-free beer. Left out for alcohol,
  soups, anything eaten with a spoon, and all food. The app computes water =
  basis − (protein + fat + carbs + fiber + salt): water, tea, black coffee come out at about
  100 per 100 ml; milk 3.5 % at 88; cola at 89. Labels don't print water, so no source has it
  to copy.
- **`carbs_g` and `carbs_and_fiber_g`:** exactly one of them. **`salt_g` and `sodium_mg`:** at
  most one.
- **Fiber:** as the source gives it. **No fiber line → left out**, never guessed. A food with no
  plant matter (meat, fish, eggs, plain dairy, oil, water, tea) → `0`.
- **Salt:** as the source gives it. Salt added in cooking, amount unknown → left out.
- **`< 0.5`, `< 0.1`, `Spuren`** → `0`.
- **Numbers** with a dot, as precise as the source, at most 3 decimals. Never rounded further.

### Units

The countable things eaten: a cup, a slice, an egg L. Not every serving is one ("30 g cereal"
isn't counted); a serving is a unit only when it is listed here.

```yaml
units:
  - size: 75 # one whole item: no name
  - name_en: slice
    size: 20
```

- **`size`** in the basis unit (`g` or `ml`).
- **`name_en`**: English, short, lowercase except codes: `cup`, `slice`, `piece`, `M`, `L`.
  One whole item (a donut, a banana) has no name.
- **Where a size comes from:** the label ("1 Becher = 200 g", "5 Stück à 50 g" → 50), else a
  typical size, said in `notes` ("egg L ≈ 58 g without shell, typical").

### Source and notes

| Key            | Rule                                                                      |
| -------------- | ------------------------------------------------------------------------- |
| `source`       | Required: one of [the list](#sources).                                    |
| `reference`    | With `source: reference`, required: one of [the list](#references).       |
| `reference_id` | With `source: reference`, required: the entry's id, as a string.          |
| `notes`        | Optional, English: the entry's name, typical unit sizes, anything unsure. |

The app keeps `notes` as the food's note and adds a line for each conversion it made:
`per 42 g → per 100 g; carbs 24 incl. fiber 1 → 23; sodium 150 mg → salt 0.375 g`.

### Examples

```yaml
# An EU pack: per 100 g and per cup; the cup is a unit
name: High Protein Hazelnut Pudding
generic_name_ru: пудинг
brand: Ehrmann
source: label
basis_amount: 100
basis_unit: g
calories_kcal: 80
energy_kj: 309
protein_g: 10
fat_g: 1
carbs_g: 6
salt_g: 0.12
units:
  - name_en: cup
    size: 200
notes: no fiber line on the label
```

```yaml
# A US pack: per serving only
name: Peanut Butter Cups
generic_name_ru: конфеты
brand: Reese's
source: label
basis_amount: 42
basis_unit: g
calories_kcal: 210
protein_g: 5
fat_g: 13
carbs_and_fiber_g: 24
fiber_g: 1
sodium_mg: 150
units:
  - size: 21
notes: serving = 2 cups
```

```yaml
# A reference: no kcal, the app computes it
name_ru: яйцо куриное вареное
source: reference
reference: usda
reference_id: '173424'
basis_amount: 100
basis_unit: g
protein_g: 12.6
fat_g: 10.6
carbs_and_fiber_g: 1.1
fiber_g: 0
sodium_mg: 124
units:
  - name_en: M
    size: 50
  - name_en: L
    size: 58
notes: 'Egg, whole, cooked, hard-boiled; unit sizes typical, without shell'
```

## Checks

The app runs them on every food before it is saved, after converting. A failed check is shown
in the form with its numbers; what it means depends on [the source](#sources).

1. **Keys:** only known keys; `name` or `name_ru`, not both; `generic_name_ru` with `name`;
   one of `carbs_g` / `carbs_and_fiber_g`; at most one of `salt_g` / `sodium_mg`; no
   `calories_kcal` for `reference` or `estimate`.
2. **Source:** one of the list; a `reference` has a `reference` from its list and a
   `reference_id`.
3. **Energy vs macros:** 4×protein + 4×carbs + 9×fat + 2×fiber against kcal. Off by more than
   5 % and more than 5 kcal → reported. Labels miss their own macros by up to about 8 %
   (rounding, polyols, the maker's factors); a missing fiber line explains 2 kcal per gram.
4. **kJ vs kcal**, when both are given: kcal × 4.184 = kJ within 2 %. If not, one is a typo;
   the one that agrees with the macros is likely right, and the pack decides.
5. **Mass:** protein + fat + carbs + fiber + salt ≤ 100 per 100 g.
6. **Salt over 5 g per 100 g:** plausible only for salt, stock, soy sauce, cured fish or ham and
   the like → reported, to look at.

## The prompt

For Gemini or any assistant, with a photo of a label, a barcode, a dish or a name. Paste it as
the first message, or keep it as a Gem's instructions.

````text
You collect food data for my calorie tracker, kcal. Report what the source says; do not
convert or compute anything: my app does that. Follow these rules exactly. When a rule says
"leave out", leave the key out. When you are unsure, say so in `notes`; never guess.

SOURCE (`source`), first that exists wins:
- label: the pack in my photo or my message. Copy it exactly as printed, even if it doesn't
  add up.
- open_food_facts: the Open Food Facts entry for the barcode.
- restaurant: the chain's published nutrition.
- reference: an official food composition database, only one of these (`reference`):
  bls (Germany), ciqual (France), cofid (UK), usda (US), cnf (Canada), mext (Japan),
  afcd (Australia). Give the entry's id (`reference_id`, as a string) and its name in notes.
  Only if you looked the entry up; a value from memory is an estimate.
- estimate: a typical recipe, or any other source (websites, apps).

NAME:
- With a fixed name (pack, menu, Open Food Facts): `name` exactly as written there, in its
  language; `generic_name_ru`: the kind of food as one short Russian noun, lowercase
  ("пудинг", "сыр", "хлеб"); `brand`.
- Without one (reference, estimate): `name_ru`, Russian, lowercase, with the state
  ("яйцо куриное вареное", "рис отварной"); `brand` only for a specific place.
- Never both `name` and `name_ru`.

BASIS: `basis_amount` and `basis_unit` (g or ml) exactly as the source gives the values. Use
per 100 g / 100 ml whenever the source has it; a serving only if it has nothing else. For an
estimate: ml for a drink, g for anything eaten (soups and yoghurts too).

VALUES: use exactly these keys, each only for what it names, in the source's own units:
- calories_kcal (only for label, open_food_facts, restaurant), energy_kj (if given)
  (for reference and estimate leave energy out: my app computes it)
- protein_g, fat_g
- carbs_g if the source's carbs exclude fiber (EU labels); carbs_and_fiber_g if they include
  it (US labels "Total Carbohydrate"). For a reference, check its documentation. Exactly one.
- fiber_g: as given. If the source has no fiber, leave it out. Food with no plant matter (meat,
  fish, eggs, plain dairy, oil, water, tea): 0.
- salt_g if the source gives salt; sodium_mg if it gives sodium. Salt added in cooking with an
  unknown amount: leave it out.
- hydration: true for a drink drunk for its water (water, tea, coffee, milk, juice, soda,
  kefir, alcohol-free beer). Leave it out for alcohol, soups, anything eaten with a spoon, and
  all food. Never give a water amount: my app computes it.
- "< 0.5", "< 0.1", "Spuren" → 0. Numbers with a dot, as precise as the source, never rounded.

UNITS: the countable things eaten, in the basis unit:
  units:
    - size: 75            # one whole item: no name
    - name_en: slice      # English, short
      size: 20
Sizes from the label ("1 Becher = 200 g", "5 Stück à 50 g" → 50), else typical, said in notes.
Leave units out if the food isn't eaten in pieces.

NOTES (`notes`, English): the reference entry's name, typical sizes, anything you are unsure
of.

ANSWER with exactly one YAML block per food and nothing after it:

```yaml
name: High Protein Hazelnut Pudding
generic_name_ru: пудинг
brand: Ehrmann
source: label
basis_amount: 100
basis_unit: g
calories_kcal: 80
energy_kj: 309
protein_g: 10
fat_g: 1
carbs_g: 6
salt_g: 0.12
units:
  - name_en: cup
    size: 200
notes: no fiber line on the label
```
````
