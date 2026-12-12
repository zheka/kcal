# kcal design

High-level design of kcal, a personal nutrition tracker.

Status (2026-11-28): **UX agreed at a high level for 0.2.** The 0.3 data, storage and backup
are in [storage.md](storage.md). Where this document tells the 0.2 model (products with two
bases, recipes, goal history), storage.md is correct. The 0.3 screens are not designed yet.
Items marked _(proposal)_ are suggestions not discussed yet; Open questions lists what is
still undecided.

## Goals and principles

- **The name is "kcal"**, all lowercase, like the unit, even at the start of a sentence or a
  title. It is defined once, `APP_NAME` in `src/config.ts`, and every use takes it from there
  (page title, installed app name, menu, messages).
- **Every text is written exactly as shown**: no automatic capitalization (no CSS
  `text-transform`, no upper-casing in code), so what is in the code is what the user sees.

- **Purpose.** Hit daily nutrition goals (kcal, protein, other macros) by composing each meal
  against them: while putting a meal together I see how balanced it is and how it moves the
  day towards its goals.
- **The meal is the unit of logging.** A meal is composed (products and recipes with amounts),
  adjusted until it fits, and saved as one logged entry. It is usually saved **before** it is
  eaten: composing a meal is the planning, there is no separate plan.
- **Personal tool first.** Built for my own use. Friendliness to new users is secondary.
- **Own product library, not a global database.** I eat a limited, repeating set of products
  and recipes. Entering a product once from its label is fine.
- **Natural amounts.** Amounts are entered in the unit that is convenient for that product:
  grams, millilitres, pieces, cups, spoons, servings.
- **Offline-first, serverless.** A PWA hosted as static files; all data on the device.
- **No AI in the app.** No model calls, no API keys. A food or a meal is recognised outside
  (the Gemini app, from a photo or a description) and arrives as JSON through the share sheet
  ([share-target.md](share-target.md)), where kcal checks it and opens it for review before
  anything is saved. The app stays offline and simple; the prompt changes without a release.
- **Data stays easy to inspect, back up, and fix with scripts.** A versioned JSON backup,
  strict import.

## Concepts

| Concept      | Meaning                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ |
| **Nutrient** | a quantity in food: `kcal`, `protein`, `fat`, `carbs`, `fiber`, `salt`, `water`, `alcohol` |
| **Food**     | something with nutrients per 100 g or per 100 ml, from its label                           |
| **Unit**     | a way to measure a food: `g` or `ml` (its base), `piece`, `cup`                            |
| **Meal**     | a logged entry: foods taken together, at a date and time                                   |
| **Water**    | a nutrient (ml): the water in drinks, counted towards a daily goal                         |
| **Goals**    | daily ranges per nutrient                                                                  |
| **Weight**   | my body weight, at most one value per day                                                  |

The data model is in [storage.md](storage.md#the-data). The sections below still say
"product" and "recipe" (0.2): a product is a food now, and 0.3 has no recipes.

### Nutrients

- The nutrients, and 0 against "not given": [storage.md](storage.md#the-data). Water is a
  nutrient too (see Water).
- `kcal` comes **from the label**, not from the macros (labels round and use other factors).

### Products

- **The base, the label and the units** of a food: [storage.md](storage.md#the-data). No
  standard volume units are built in: "cup" means whatever my cup holds. There is no `kg` or
  `l`.
- The **last unit and amount used** for a food are preselected the next time.
- **Nutrients can be entered and shown per any unit** of the product (agreed in principle):
  the product form has its units section right away, and the nutrient values are entered
  "per [100 g ▾]", where the selector also offers the product's units of that base
  (`per bar` = 45 g). So a label's per-serving column is copied as printed, and the app
  converts it to per 100 of the base.
- _(proposal)_ A soft warning when kcal and `4·P + 4·C + 9·F` differ by more than ~15%
  (catches typos like 25 for 2.5); it never blocks saving.
- Amounts are decimals (`0.5 cup`); no fractions.
- **Units are defined in the food form** (a units section: name + g or ml), also when it is
  opened from the composer (0.3: tapping a food's name; the composer's own **＋ new unit…** is
  gone, [ui-0.3.md](ui-0.3.md)).
- Grams are measured with a kitchen scale, so `g` is the everyday unit; other units are a
  convenience for things not worth weighing (an egg, a slice, my mug).

### Recipes

0.3 has no recipes. Dishes come later: [dishes-and-ai.md](dishes-and-ai.md).

### Meals

A meal is the logged entry: a group of products and recipes **taken together**, at a date
and time. It has no name; a standalone snack or a single product is a meal too.

- Meals are **live** (see Editing foods): they store only their foods, amounts and units;
  their nutrients are computed from the current foods. How meals are stored:
  [storage.md](storage.md#the-data).
- **No name.** An optional free-text name may be added later if a need shows up; nothing
  depends on it.
- **Date and time** (agreed): set in the meal composer with a date-time control. It defaults
  to **now** when the composer is opened from today, and to a time on that day when opened
  from another day: one minute after that day's last meal, or 12:00 if it has none. The
  date decides which day the meal counts towards; the time orders the meals within the day.
  It is the time the meal is (or will be) eaten, so it can be in the future.
- **`consumed_at` is the local date and time where the meal was eaten, with that place's
  offset** (storage.md, The data): a meal at 08:30 in Tokyo shows 08:30 on that day, also
  back home. A new time takes the phone's current zone; a meal whose time is not edited keeps
  its string, offset too. The composer edits only the minute; the hidden seconds keep meals in
  the same minute in the order they were logged. Within a day, meals are in the order of their
  local times.

### Goals

Agreed:

- **Goals are one record**: at least and at most per nutrient, only for the nutrients I care
  about. There are no past goals: a past day shows the current goals. See
  [storage.md](storage.md#the-data). Nutrients without a goal are counted and shown, just not
  compared with anything.
- Goals change a few times a year: the goals form lives in the menu.
- **Nutrients without a goal are still shown** (agreed), e.g. to see the balance of protein,
  fat and carbs in the diet: **the chart has a bar for every nutrient** (agreed), plus the
  macro split as shares of the energy, e.g. `P 30% · F 30% · C 40%`.
- Goals are **daily only**. Weekly and monthly averages are reports over the daily data, to
  add later, not goals.
- **Dates** (agreed): a day's title has the weekday and no year (`Wed, Nov 18`, or `Today`).

### Weight

Agreed:

- A **daily body weight**: at most one value per day (kg, one decimal); entering it again
  replaces it. Days without a weight are simply gaps.
- **Logged from the day screen**: a small weight button near the date that **shows the last
  weight** ("78.4 kg") and opens a number field prefilled with it, for the day on screen.
- **Weight charts belong to the Stats screen** (see Screens), with the weekly, monthly and
  yearly reports. _(proposal: daily points plus a trend line, e.g. a 7-day moving average,
  since daily weight jumps with water and food.)_
- **No built-in linking** of weight with kcal (no estimated burn, no goal suggestions): deeper
  analysis is done by exporting the data to an AI. So the export must carry everything:
  meals, foods, goals and weights.

```json
"weights": [{ "date": "2026-11-17", "kg": 78.4 }]
```

### Water

Agreed:

- **Water is counted by the water content of drinks and soups**, as hydration and
  kidney-health guidance count it: total fluid matters, coffee and tea included (their diuretic
  effect is small), while sugary sodas are a matter of sugar, not fluid; a soup's liquid is
  drunk. Other food is left out (its water, about 20% of total intake, is covered by the margin
  in fluid targets).
- **Water is a nutrient** (ml). Drinks and soups carry a water value by their content: water
  1 ml per ml, coffee and tea about 0.99, milk about 0.88, broth soups about 0.85–0.9.
- **The water goal** is a target like the others (e.g. 2000 ml), and water has its own bar in
  the day chart, on its own scale (ml).
- **No built-in foods** (agreed). Water is an ordinary food that reset creates
  ([storage.md](storage.md#global-operations)), editable like any other. Pure protein, fat or
  carbs, to estimate a meal as macros, are foods you make yourself if you want them.
- **Quick buttons** (agreed) on the day screen start a meal: each is a label (an emoji or a
  short text) and, optionally, a food with an amount. One with a food opens the composer with
  that food and amount in it (💧 → water 250 ml); one without opens an empty meal (🍽️). A
  fresh start has 💧 and 🍽️. They are preferences, in the backup
  ([storage.md](storage.md#the-data)); for now they are changed by editing the backup JSON (a
  screen may come later).
- Drinks are rows in the day list like any meal; every row shows the nutrients that have
  goals, so a glass of water shows its `250 ml water`.

### Editing foods: everything is live

Agreed:

- **Meals and recipes store only food + amount + unit.** All numbers are always computed from
  the current library: a recipe from its ingredients (all the way down), a meal from its
  foods.
- So **editing a food changes everything that uses it**: past meals, recipes, recipes that
  contain those recipes. That is what an edit is for: **a correction** (a typo, a better
  weight for a unit, a fixed recipe). Changing `oats` changes `oats with honey` and every
  meal with either.
- **When a food really changes** (a new recipe from the manufacturer, chili cooked with more
  beans, a different cup), it is a **new food** (or a **new unit**), and the past keeps the
  old one.
- **The UI makes the difference explicit.** Editing a food that is used says what it will
  change ("used in 14 meals and 2 recipes; saving changes them too"). Next to **Edit** there
  is **Copy as new**: a new food prefilled from this one, to change and save under a new name.
  _(proposal: Copy as new offers to delete the old food, so the chips show only the new one.)_
- The same holds for units: changing a unit's grams corrects every use; a different cup is a
  new unit.
- A delete sets `deleted_at`: meals keep the food ([storage.md](storage.md#local-changes)).

## Screens

### Day (the main screen)

**The whole day fits on one phone screen** (agreed): the day chart plus 5–6 meals (snacks
included) and water, without scrolling. The target phone is a **Pixel 8a** (412 × 915 CSS px);
layouts are checked with screenshots at that size.

- **Closing a screen: × in the top-right corner** (agreed), the usual pattern for sub-screens
  and sheets, as a 48 × 48 px tap target; the title is on the left. It returns to the screen it
  was opened from, and on a form it discards what wasn't saved, so **forms have no Cancel
  button**. A form left to create a product for it (from the food picker) stays as it was. The
  day screen has ‹ date › and ☰ instead, since its arrows move between days. Icons are drawn
  as SVG.
- **One theme: dark** (agreed), whatever the phone's setting. Colours are tokens, so more
  themes can be added later as other sets of them.
- **The main actions stay at the bottom**, within thumb reach: ＋ Eat on the day screen,
  Save, Delete… in the composer and the forms (a bar that stays in view while the screen
  scrolls).

- The **same chart as in the meal composer**, without a meal being edited: taken vs the
  daily goal for each nutrient that has one.
- The **day's meals**, **newest first** (the meal just logged sits right under the chart).
  A meal row is **compact** and shows **no
  ingredients**: its time and **the nutrients that have goals** that day (agreed), e.g.
  `690 kcal · 48 g protein · 300 ml water`, so every meal, a glass of water included, shows
  how it moves each goal. Drinks are rows like any other meal. _(Before the first goals:
  kcal, proposal.)_
- **Tapping a meal row opens it** in the meal composer (agreed; no edit icon), which also
  offers **Eat again** and **Delete** (two-tap).
- **Quick buttons** (see Water) open the composer for the day on screen (see the meal time
  defaults), empty or with their food. They are **round buttons stacked in the bottom-right
  corner** (agreed), Android style, from top to bottom: weight (once it exists), then the
  quick buttons in their order. The list leaves room at its end so the last meal can scroll
  clear of them.
- A **weight button**, showing the last weight; tapping it logs the day's weight (see
  Weight). Its icon is drawn by the app (a classic iron scale weight), since no emoji fits.
- **Other days**: small ‹ › arrows next to the date, in the header bar. No swiping: going
  back is rare. Moving between days replaces the screen, so the back button leaves the day
  rather than stepping through days. Today is `#/`, other days `#/day/YYYY-MM-DD`. A date
  picker may be added to the menu.
- _(proposal)_ Library, goals and backup are reached from a menu.

### Meal composer

Where the planning happens.

- A list of ingredients, each with an amount and a unit, and its nutrients.
- **Finding a food** (agreed): a text field with a row of chips (one line, scrolling
  sideways); typing filters the chips, ignoring case. Products and recipes are in the same
  list. _(proposal: chips ordered by recency, most recently used first.)_
- **Added inline** (agreed): tapping a food adds it to the ingredient list at once, with its
  last-used unit and amount prefilled. Amounts are adjusted right there in the list while the
  chart updates, so a whole meal can be added first and tuned after.
- **Amount** is typed (numeric keypad). **Unit** is a selector of the food's units (`g` plus
  its own, e.g. `piece`, `cup`).
- **One line per ingredient**: name with its kcal below, amount, unit, remove.
- Ingredients can be removed from the list.
- **The day's chart is the guidance** (agreed). **One bar per nutrient, all of them**, in three
  parts from the bottom: **faded** = already taken today (other meals of the day), **bright**
  = this meal, **empty** = what remains to reach the goal. Updated on every change, so adding
  an ingredient or changing an amount shows at once how the meal moves the day. No per-meal
  target and no suggestions: I judge the meal's size myself.
- **Built so:** vertical bars side by side, each in its nutrient's colour, labelled with its
  numbers (`1200 + 690` over `/ 2000`).
- **Bars of the same unit share one scale** (agreed), so equal amounts are equally high: 10 g
  of protein is as high as 10 g of fat. The full height of the gram bars is the largest goal
  or total among protein, fat and carbs; kcal has its own scale, set apart by a thin divider.
  Going over a goal: the bar passes its goal line, and the numbers turn red.
- A nutrient **without a goal** has a bar too, with a dashed outline and no goal line
  (`46`; 0.3: no "no goal" text). No macro split under the bars (removed in 0.3: noise).
- The chart stays at the top of the composer while the ingredients scroll; its bright part and
  `+` numbers are the meal's own totals (0.3: no separate "This meal" line).
- **Save** logs the meal; **×** closes the composer and discards it.
- **New foods wait for the meal** (agreed). A product created from the composer, or a unit
  added to a food there, is **pending**: it exists only in this meal until the meal is saved,
  and is saved together with it; **×** discards it with the meal, without asking. Rows with a
  pending food show a **new** badge (tapping it opens the food to edit), pending units are
  marked new in the unit selector ("cup (new)"), and Save says what it saves ("Save + 1 new food, 1 new unit"; 0.3: "Save (+2)"). The product form opened from a meal says **Done** instead of Save; a
  scanned barcode that is already in the library offers **Add it** (to the meal) instead of
  Open it. The recipe form works the same way.
- **Eat again** (agreed): open any past meal and press **Eat again**; the composer opens with a
  copy of its ingredients and amounts as a new meal for **now**, to adjust and save. This is how
  repeated meals are logged; there are no meal templates or recent-meal chips (a meal has no
  name to show on a chip).

### Library

- **Products can be created from several places** (agreed): from the library (to add a
  product without eating it) and from the composer, when the typed name matches nothing (a
  "＋ create" chip opens the product form with the name filled in; after saving, the product
  is added to the meal).
- **Product form**: name, units, and nutrients entered per any unit (see Products).
- **Scanning a barcode** (agreed): a small barcode button inside the right edge of the field,
  in the food search of the meal composer and recipe form, in the Library's search, and in a
  new product's name field. The browser's built-in barcode reader is used (Chrome on Android;
  where a browser has none, the button isn't shown, and there is no typing of numbers). In a
  food search, a barcode of one of my products adds it, like its chip; an unknown one opens
  the new-product form for the meal, looked up as below (Done adds it as a new food). In the
  Library's search, a barcode of one of my products opens it; an unknown one goes straight to
  a new product, looked up and saved to the Library. In the product form, a barcode already in
  the library opens that product (or, for a meal, offers to add it) instead of making a
  duplicate. Otherwise it is looked up on Open Food Facts, which fills the name (with brand)
  and kcal, protein, fat and carbs per 100 g, or for drinks per 100 ml (values it doesn't give
  stay empty). Water isn't in Open Food Facts. Nothing is saved until Save, and the barcode is
  kept with the product, also when Open Food Facts doesn't know it. Only the barcode is sent.
- **Recipe form = the meal composer** (agreed): ingredients with amounts and units, inline,
  with live totals. After composing, the recipe gets its **units**: what it makes ("6
  servings", "4 pieces", "1600 g" if the pot is weighed), at least one.
- No "save meal as recipe": a meal and a dish are different things.
- Foods can be edited and deleted. What a delete does: [storage.md](storage.md#local-changes).

### Stats and reports

A separate screen (from the menu) for looking back: weekly, monthly and yearly averages of
the nutrients against the goals, and weight charts. _(Contents to design later; the day
screen stays about today.)_

### Goals and menu

- Goals: one form with a target per nutrient (empty = no goal); see Goals.
- Menu: where to go (Library, Goals, Settings), and last **App version** (agreed): the data format's
  semver, then the build as the short commit hash and the build date
  (`0.4.0 · a1b2c3d · 2026-11-20`), and what a tap does: check
  for an update ("Tap to check for updates", "Up to date", "Offline: connect to check for
  updates"), or install one that is ready ("Update available: tap to install"), which reloads
  into the new version. A new version otherwise downloads in the background and takes over on
  the next launch; the app never reloads by itself.
- Settings (a screen from the menu): the app itself. First **Backup**: Export and Import, what
  is saved (`Saved: 12 products, 3 recipes, 140 meals`), its size and the data format's version
  (`0.05 MB · data format kcal 0.2.0`), shown apart from the app's version, as the two change
  independently. Then **Google Drive**: the backup to a Drive file
  ([drive-backup.md](drive-backup.md)).

## Technical design

### Stack

A static PWA with no server (see UI rendering for the choice of Preact):

- **TypeScript + Vite**; one-way data flow (a form → `apply` → the screen reads again; see
  [ui-0.3.md](ui-0.3.md)).
- **Preact + `@preact/signals`** for views, written as JSX components.
- `src/core/` pure logic (units, nutrient maths, recipes, goals, integrity checks), no DOM,
  storage or Preact; `src/data/` storage, backup and exports; `src/ui/` components. Charts are
  hand-drawn SVG, no chart library.
- **Vitest** for unit tests and jsdom UI tests (with Preact's testing library); ESLint +
  Prettier.
- **vite-plugin-pwa**: installable, offline, updates applied on the next launch.
- **GitHub Pages**, deployed by GitHub Actions on push to `main`; CI runs lint, tests, build
  and `npm audit --omit=dev`.

### Stored data

The data model, each write and read, the checks and the failures are in
[storage.md](storage.md); the backup file in [backup-format.md](backup-format.md); how the 0.3
screens read and save, and the failure screens, in [ui-0.3.md](ui-0.3.md). The converters
between formats: [convert.md](convert.md).

**Three forms of the data** (agreed, the guiding principle):

```
forms ──(save: check, convert)──▶ stored data ──(derive)──▶ values for the screens
  ▲                                    │
  └──────────(open a form to edit)─────┘
```

- **The stored data is primary**: the one source of truth. Forms convert to it, and the
  screens compute from it.
- **Normalized**: each fact is stored once; nothing derived, duplicated or cached is stored.
- **Data flows one way.** Computed values are never edited and never written back. A form
  that opens to edit starts from the stored data.
- **Conversion happens in one place**: form → stored.
- **No cascading writes**: an edit changes stored data, and everything derived is computed
  again.
- **Only the stored format is versioned**; forms and computed values can change freely. A
  change that older data does not fit comes with a converter in the app (other people use
  kcal): no move by hand, no fresh start.
- **Size**: meals hold only references and amounts, so the data grows by roughly 0.5–1 MB a
  year.
- **Sync later**: records have ids and `deleted_at`; sync adds `updated_at`.

### Backup vs analysis export

Two different files for two different readers:

- **Backup**: the stored data exactly (ids, references). For restore and scripts.
- **Analysis export** (for an AI): flattened and self-explanatory: each meal with its time, food
  names, grams and computed nutrients; daily totals with the goals; weights.
  Generated from the derived data, never imported. This keeps the backup exact without making
  analysis depend on joining ids.

### UI rendering

Agreed: **Preact** from the start.

- kcal's UI is highly interactive: the meal composer (an inline editable list
  with a live chart), product and recipe forms with unit selectors, the goals form, stats.
  Writing each screen as a function of the data avoids hand-written DOM syncing, which is
  where bugs would come from, and typing in an amount never loses focus.
- How a screen gets its data: [ui-0.3.md](ui-0.3.md).
- `src/core/` stays framework-free: the signals wrap plain functions, which are tested
  without Preact.

**Runtime libraries are allowed**, since Vite bundles them into the app and the service
worker caches them with it, so they work offline and update together with the app. A library
is added only when it is small, widely used, actively maintained, has few dependencies of its
own, and solves a real problem. Not needed so far: a chart library (a few bars and a line,
drawn in SVG), a date library (`Intl` and `Date` suffice). Never loaded from a CDN at runtime;
fonts and icons are bundled too.

## Later

- Stats screen contents: weekly/monthly/yearly averages against goals, weight charts.
- More nutrients (`sugar`).
- Product lookup in Open Food Facts (search, barcode) to prefill a new product.
- Sync between devices.
- Analysis export for AI (see Technical design), CSV if useful.

## Open questions

UX details still to decide:

1. ~~Unknown nutrient values~~: decided, an omitted nutrient counts as 0.
2. ~~New food replacing an old one~~: decided, names can repeat
   ([storage.md](storage.md#the-data)).
3. **Meal rows** on the day screen: totals as numbers or as a small inline chart; what tapping
   the row itself does.
4. ~~Water in the day list~~: decided, drinks are rows like any meal, showing the nutrients
   that have goals.
5. The _(proposal)_ items above, to confirm or change while building.
6. ~~A unit in use can't be removed~~: in 0.3, a unit is never removed, only deleted
   ([storage.md](storage.md#the-data)).
7. **Barcodes: one product, several packs; adding and removing barcodes; merging products**:
   discussed in [barcodes.md](barcodes.md). Skipped for now.

## First prototype

Agreed scope: the smallest app I can use every day for eating against my goals.

| In                                                                                    | Later                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Products with units, nutrients entered per any unit; created from library or composer | Water: next, see Water                                    |
| Recipes (composer + yield), recipes inside recipes                                    | Weight, Stats screen, analysis export                     |
| Meal composer: chips, inline amounts, unit selector, date/time, the live chart        | Copy as new, archiving (editing with "used in N" warning) |
| Day screen: chart, meal rows, ‹ › days, ＋ Eat, Eat again, delete                     |                                                           |
| Goals form (effective from today, history kept)                                       |                                                           |
| Backup export/import, installable PWA, deploy to GitHub Pages                         |                                                           |

- **No existing data to import**: the library starts empty, so creating products quickly
  (from the composer, label values copied as printed) matters most in the first days.
- **Built directly, no mockup**: the feel of the composer and whether the day fits on one
  screen are judged on the phone, then adjusted in rounds.
- Prototype defaults for open questions: kcal required, other nutrients optional; meal rows
  show time and `kcal · protein`; tapping a row opens it like the edit icon; storage in
  `localStorage`.

## Implementation plan

1. **Done:** scaffold: Vite, TypeScript, Preact + signals, Vitest, ESLint + Prettier, PWA,
   deploy.
2. **Done:** core: units, food table, nutrient maths with unknowns, recipes, goals, integrity
   checks (pure logic + tests, `src/core/`); backup format and strict import
   (`src/data/backup.ts`).
3. **Done:** storage (`localStorage`, check on load, problem screen), the app state
   (`src/state/store.ts`), backup export/import in the menu; library: product form (values per
   any unit, units, typo hint), recipe form (ingredient editor with food chips, create product
   from the picker, new unit from a row, live totals, yield); delete unused foods.
4. **Done:** day screen (chart, meal rows, ‹ › days, ＋ Eat), meal composer (ingredient editor,
   date and time, live chart, Eat again, two-tap delete).
5. **Done:** goals form in the menu (effective from today, history listed); past days show
   their own goals and say so.
6. **Done:** the backup format of [backup-format.md](backup-format.md): stored data as the
   primary form (per-gram products, recipes eaten in their own units, UTC times, canonical
   JSON, at most 3 decimals, exact quantities); water as a nutrient with built-in foods (water,
   protein, fat, carbs) and ＋ Water; meal rows showing the nutrients that have goals.
7. **Done:** format `kcal 0.2.0`: products per g and/or per ml, units in g or ml, zeros
   stored, empty lists omitted, no built-in foods (water is an ordinary product), quick
   buttons in `settings`, round and stacked bottom-right (the day screen's ＋ Eat and ＋ Water
   became the two default buttons, 🍽️ and 💧); tapping a meal row opens it.
8. Weight logging; then the Stats screen (reports, weight charts) and the analysis export.
