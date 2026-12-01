import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  deleteMeal,
  draftTable,
  handBack,
  isChangedFood,
  isMealDraft,
  isNewFood,
  mealDraft,
  mergedDraft,
  newMealDraft,
  readMeal,
  saveLabel,
  takePicked,
  whatsNew,
  type MealDraft,
} from '../core/mealDraft';
import { defaultMealMinute } from '../core/meals';
import { dayTotals, ingredientsTotals, mealDate } from '../core/nutrition';
import { addDays, isValidLocalMinute, startOfDate } from '../core/time';
import type { Meal, Snapshot } from '../core/types';
import type { MealQuery } from '../data/store';
import { ConfirmButton } from './ConfirmButton';
import { DayChart } from './DayChart';
import { dayPath } from './DayScreen';
import { dropDraft, loadDraft, openFoodForMeal, startFood, type MealStart } from './drafts';
import { useFormDraft } from './formDraft';
import { IngredientsEditor } from './IngredientsEditor';
import { ReadFailed } from './ReadFailed';
import { goBackTo, paths, replaceRoute, today } from './router';
import { useSave } from './save';
import { isAppFailure } from './shell';
import { useSnapshot, useStore } from './snapshot';

/** The days of meals that the composer reads: recent foods and their last amounts. */
const RECENT_DAYS = 30;

/** The routes of the composer (docs/ui-0.3.md, Routes). */
export type MealRoute =
  | { kind: 'new-meal'; date?: string }
  | { kind: 'meal'; id: string }
  | { kind: 'meal-again'; id: string };

const isLive = (meal: Meal | undefined): meal is Meal =>
  meal !== undefined && meal.deleted_at === undefined;

/**
 * The meal composer (docs/ui-0.3.md, How a screen gets its data): it reads the last 30 days
 * and its meal by id, and from the start of the meal's day if that is earlier. A meal that is
 * not stored (or is deleted) is gone: nothing to save.
 */
export function MealScreen({ path, route }: { path: string; route: MealRoute }) {
  const id = route.kind === 'new-meal' ? undefined : route.id;
  const startDay = route.kind === 'new-meal' ? (route.date ?? today.value) : today.value;
  /** The day of the meal as the draft has it, once the composer shows it. */
  const [day, setDay] = useState<string>();
  const query = useMemo((): MealQuery => {
    const since = Math.min(
      startOfDate(addDays(today.value, -RECENT_DAYS)),
      startOfDate(startDay),
      day === undefined ? Infinity : startOfDate(day),
    );
    return id === undefined ? { since } : { since, ids: [id] };
  }, [id, startDay, day]);
  const { snapshot, failure, reload } = useSnapshot(query);
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  if (!snapshot) return null;

  const source = id === undefined ? undefined : snapshot.meals.find((m) => m.id === id);
  const gone =
    (route.kind === 'meal' && !isLive(source)) ||
    (route.kind === 'meal-again' && !isLive(source) && !isMealDraft(loadDraft(path)));
  if (gone) return <p class="empty">This meal is gone.</p>;
  return (
    <MealComposer
      path={path}
      route={route}
      startDay={startDay}
      source={source}
      snapshot={snapshot}
      query={query}
      reload={reload}
      onDay={setDay}
    />
  );
}

/** A draft that the composer can show as it is: not one with picked foods to add. */
const isOwnDraft = (kept: unknown) => isMealDraft(kept) && !kept.picked?.length;

/**
 * Where a meal is put together: foods and amounts, while the day chart shows what was taken
 * (faded), this meal (bright) and the goals. Save logs the meal, with the foods that it made.
 */
function MealComposer({
  path,
  route,
  startDay,
  source,
  snapshot,
  query,
  reload,
  onDay,
}: {
  path: string;
  route: MealRoute;
  startDay: string;
  /** The stored meal: the one edited, or the one to eat again. */
  source: Meal | undefined;
  snapshot: Snapshot;
  query: MealQuery;
  reload: () => void;
  onDay: (day: string) => void;
}) {
  const store = useStore();
  const [draft, setDraft] = useFormDraft<MealDraft>(
    path,
    (kept) => {
      if (isMealDraft(kept)) {
        // Back from the food form: a row for each food that it chose.
        return takePicked(kept, snapshot.meals, draftTable(snapshot.foods, kept));
      }
      const now = new Date();
      if (route.kind === 'meal' && source) return mealDraft(source);
      if (route.kind === 'meal-again' && source) {
        const minute = defaultMealMinute(snapshot.meals, today.value, now);
        return newMealDraft(store.newId(), minute, source.ingredients);
      }
      const start = kept as MealStart | undefined;
      const minute = defaultMealMinute(snapshot.meals, startDay, now);
      const draft = newMealDraft(store.newId(), minute, start?.ingredients ?? []);
      if (!start?.eat) return draft;
      // A food form's Eat: a row for its food, at its last amount.
      const eating = handBack(draft, start.eat.id, start.eat.food, start.eat.old);
      return takePicked(eating, snapshot.meals, draftTable(snapshot.foods, eating));
    },
    isOwnDraft,
  );
  const [submitted, setSubmitted] = useState(false);
  const table = useMemo(() => draftTable(snapshot.foods, draft), [snapshot.foods, draft]);

  const day = isValidLocalMinute(draft.minute)
    ? draft.minute.slice(0, 10)
    : draft.old
      ? mealDate(draft.old)
      : startDay;
  useEffect(() => onDay(day), [day, onDay]);

  const { save, busy, message, notice } = useSave({
    query,
    onSaved() {
      dropDraft(path);
      // To the meal's day, wherever the composer was opened from (Eat again, a food's Eat).
      goBackTo(dayPath(day));
    },
    onMerge(theirs, merged) {
      setDraft((d) => mergedDraft(d, merged, theirs));
      setSubmitted(false);
      reload();
    },
  });
  if (notice) return notice;

  const check = readMeal(draft, new Date());
  const errors = submitted ? check.errors : new Map<string, string>();
  const others = snapshot.meals.filter((m) => m.id !== draft.id);
  const meal = ingredientsTotals(table, check.ingredients);
  const isStored = draft.old !== undefined;

  function submit() {
    setSubmitted(true);
    if (check.save) save(check.save.old, check.save.next);
  }

  const show = (key: string) => {
    const error = errors.get(key);
    return error && <p class="error">{error}</p>;
  };

  return (
    <form
      class="form composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div class="composer-chart">
        <DayChart
          goals={snapshot.goals}
          taken={dayTotals(table, others, day)}
          meal={meal}
          hidden={snapshot.preferences.hidden_nutrients}
        />
      </div>

      <section class="section">
        <IngredientsEditor
          foods={table}
          goals={snapshot.goals}
          meals={snapshot.meals}
          rows={draft.rows}
          onChange={(rows) => setDraft((d) => ({ ...d, rows }))}
          isNew={(id) => isNewFood(draft, id)}
          isChanged={(id) => isChangedFood(draft, id)}
          onCreateFood={(name) => startFood({ name, meal: path })}
          onCreateFromBarcode={(barcode) => startFood({ barcode, meal: path })}
          onOpenFood={(id) =>
            openFoodForMeal(
              path,
              id,
              draft.foods.find((f) => f.id === id),
              isNewFood(draft, id),
            )
          }
          errors={errors}
        />
        {show('ingredients')}
      </section>

      <label class="field">
        <span class="label">Consumed at</span>
        <input
          class="input"
          type="datetime-local"
          aria-label="Consumed at"
          value={draft.minute}
          onInput={(e) => {
            const minute = e.currentTarget.value;
            setDraft((d) => ({ ...d, minute }));
          }}
        />
        {show('time')}
      </label>

      {message && <p class="error">{message}</p>}

      <div class="actions action-bar">
        <button type="submit" class="button primary" disabled={busy}>
          {saveLabel(whatsNew(draft, check.ingredients))}
        </button>
        {isStored && (
          <>
            <button
              type="button"
              class="button"
              onClick={() => {
                dropDraft(path);
                replaceRoute(paths.mealAgain(draft.id));
              }}
            >
              Eat again
            </button>
            <ConfirmButton
              class="push-right"
              label="Delete"
              confirmLabel="Tap again to delete"
              onConfirm={() => {
                const del = deleteMeal(draft, Date.now());
                if (del) save(del.old, del.next);
              }}
            />
          </>
        )}
      </div>
    </form>
  );
}
