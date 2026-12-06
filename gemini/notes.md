# Notes for the skills

What earlier work on meal recognition taught, kept for whoever edits the skills here. It is not
part of any skill: never upload it with one.

The source: the lab's meal composer, where kcal asked Gemini Flash-Lite through the API with its
own prompt (v4 to v6, November 2026), and 1,000 example meals written by hand to test that
prompt's format. The format (questions as chips, ranges for each amount) is gone; what it learned
about the model and about meals is below. The full record is in this repo's history, at commit
ad0f88c: `docs/lab-meal-prompt.md` (the rules and why), `docs/lab-meal-format.md` (the format,
how it came about, when to ask), `docs/lab-meal-examples.md` (the 1,000 meals).

The Gemini app runs a different model in a conversation, so these are hints to check, not
rules: a lesson from Flash-Lite may not hold there, and a rule it needed may be noise there.

## What the model did, and what fixed it

**Examples are copied, more than rules are followed.**

- A meatball example gave a photo's meatballs the example's words and sizes; a cutlet example
  turned meatballs into "котлеты". Examples should be of foods unlike the ones tried.
- A rule (a stated milk is not asked about) failed every time until an example showed it.
- Words in examples are copied as they are: Russian sizes came out uninflected ("большая" next
  to a masculine name), English ones untranslated ("cup", "pc.", "small") in a Russian answer.
- A list of values in the prompt (coffee: 99 % water) was copied onto a cappuccino, whose milk
  makes it about 90.

**Names of fields are read literally.**

- `water_g` got each food's water content (squid 75, waffles 22), not the water drunk.
- `hydration_ml` inside a block of values per 100 got the amount drunk (a 330 ml can: 330):
  the key has to say its unit and its scale.
- A rule placed on the field it governs (a schema's description, a table row) was followed
  better than the same rule in the prompt; so was a short checklist of the rules broken most, at
  the very end.

**Amounts.**

- A weight written in two places is multiplied twice: a 72,000 kcal omelette, 9 tacos. One
  place for the amount, no arithmetic in the records.
- Countable things are better counted (2 eggs) than weighed.
- Plainly visible toppings were offered as "maybe 0 g".
- A stated total weight ("гречка с котлетой, 350 г") was split into foods, once losing the
  buckwheat.

**Stated things were still questioned:** "на овсяном" got an alternative of cow's milk, "съел 20
штук" got 15 or 25, "два стакана" got 1. Only an example fixed it.

**Alternatives were variants of a wrong guess:** a tuna steak as beef, with horse as the
alternative and no fish. Ask for different foods, not variants. Misrecognition itself (tuna as
beef, tostadas as tacos, folded toasts as lavash) can't be fixed in a prompt: it is corrected in
the conversation.

**What made answers worse:**

- Other people's plates and cups in the background were the commonest wrong foods.
- A "lump small things together" rule made a sushi tray one food; each kind of piece is its own.
- Splitting a known dish for a question that didn't matter (pho into its parts) lost the dish's
  values; a dish kept whole has the model's best values.
- Questions about my share of a plate or how much broth I drank were guesses at what a photo
  can't show, in every meal; "all of it, by me alone" removed them.
- Condiments on the table became "0 g oil" rows.
- A vague input ("бизнес-ланч") with invented alternatives was noise: a typical meal is the
  answer.
- Rules that need arithmetic or a view of the whole answer (a kcal threshold, at most three
  questions) were broken at random without thinking. Thinking helped the rules, not
  recognition.

**Names:** dishes named by plate became containers ("Тарелка с завтраком"), which never match
anything later. The model doesn't see its earlier answers, so it can't keep names the same; the
plainest usual name is what makes them match most often.

**Runs vary:** a rule is judged on two runs or more of the same meal.

## Hard cases

From the 1,000 example meals: the kinds of meal that needed a decision. Marked *not in the
skill* where `report-food` doesn't say what to do yet (as far as reading it tells).

**What it is**

- Two independent unknowns on one food (the filling and the topping): two foods.
- Two that depend on each other: one question of the combinations.
- With or without, where it is the kind (a Mexico City quesadilla may have no cheese).
- A set-menu course of unknown kind: very different dishes, in different bases.
- Different pieces in one serving (mixed meats on a grill, mixed fillings): a food each when
  visible.
- Different drinks over an evening, or a list of them: a food each.
- A zero-kcal drink (diet cola): not the sugared one's values.

**How much**

- A menu size that is a number of pieces (6 or 9 nuggets): a count.
- Sizes as fractions (¼ or ½ chicken).
- A kind that brings its own size (a corner piece of cake).
- A stated total weight across foods: the total stays exact.
- An add-on per serving, several servings: the add-on counted with them.
- "Seconds": the same food, a larger count.
- *Not in the skill:* a raw weight with the bone ("1 kg ribs, raw"): what was weighed is not
  what was eaten.
- *Not in the skill:* parts left by habit (khinkali tops).
- *Not in the skill:* a liquid mopped up with bread.
- *Not in the skill:* samples spat out (a tasting).
- *Not in the skill:* a drink diluted with water: the size is of the drink.
- *Not in the skill:* a fraction of a scanned pack ("half of this").
- A unit from the pack (a square of chocolate), "a handful": units with a size.
- *Not in the skill:* eating from the pot: ladles as the unit.
- A host's pours, glasses over an evening of toasts: both size and count unsure.

**The photo**

- *Not in the skill:* a photo after eating, or before and after.
- *Not in the skill:* a closed container: only the text tells.

**Big meals** (a tasting menu, conveyor sushi plates, dim sum baskets, meze, buffet plates,
street-food stalls, an evening of snacking): one food per plate, basket or stall is fine; many
small foods are fine too.

## An open idea: when to ask

`report-food` asks "when your guess could be far off for something that matters". The lab's
code decided it with a number instead:

- **A day can't be counted better than about 5–10 %**, whatever is asked: foods vary 10–20 %
  from their table values, labels may be 20 % off, careful weighing 5–10 %, a day's burn about
  ±10 %. A question is worth asking only if the meal would be off by more than that without it.
- **A budget per meal: 12 % of its kcal, at least 15, at most 120** (60 kcal in a 500 kcal
  lunch, 15 for a coffee alone). With about four meals a day, a day is off about half as much
  as one meal: 12 % a meal is about 5 % a day. 8 % a meal asked about half again as many
  questions, finer than counting can be.
- **Largest doubt first**, until what is left fits the budget; doubts left unasked add up as
  independent errors (the root of the sum of squares), not a plain sum, or ten sushi pieces of
  ±15 kcal each would ask five questions. A doubt under 15 kcal is never asked; no cap on the
  number (it never needed one).
- **Kcal only:** what changes protein a lot changes kcal too.

In a chat this is arithmetic the model would do before asking, with code execution if it has
it. Worth trying when the skill's questions feel too many or too few.
