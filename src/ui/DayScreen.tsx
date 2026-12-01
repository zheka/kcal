import { useMemo } from 'preact/hooks';
import { formatNumber } from '../core/format';
import { hasGoals } from '../core/goals';
import {
  buildFoodTable,
  dayTotals,
  ingredientsTotals,
  mealsOn,
  unitOf,
  type FoodTable,
  type Totals,
} from '../core/nutrition';
import { charCount } from '../core/text';
import { addDays, localMinuteOf, startOfDate } from '../core/time';
import type { Goals, QuickButton } from '../core/types';
import { isAppFailure } from './shell';
import { DayChart } from './DayChart';
import { startMeal } from './drafts';
import { ChevronLeftIcon, ChevronRightIcon, TodayIcon } from './icons';
import { MealValues, mealSummary } from './MealValues';
import { ReadFailed } from './ReadFailed';
import { navigate, paths, replaceRoute, today } from './router';
import { useSnapshot } from './snapshot';

export function dayPath(date: string): string {
  return date === today.value ? paths.today() : paths.day(date);
}

/** A day's title: `Today`, or the date with its weekday, no year, e.g. `Wed, Nov 18`. */
export function dayTitle(date: string): string {
  if (date === today.value) return 'Today';
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/**
 * The header of a day: ‹ date ›, and a button back to today (off on today). Moving between
 * days replaces the screen.
 */
export function DayNav({ date }: { date: string }) {
  return (
    <div class="day-nav">
      <button
        type="button"
        class="icon-button"
        aria-label="Previous day"
        onClick={() => replaceRoute(dayPath(addDays(date, -1)))}
      >
        <ChevronLeftIcon />
      </button>
      <h1>{dayTitle(date)}</h1>
      <button
        type="button"
        class="icon-button"
        aria-label="Next day"
        onClick={() => replaceRoute(dayPath(addDays(date, 1)))}
      >
        <ChevronRightIcon />
      </button>
      <button
        type="button"
        class="icon-button go-today"
        aria-label="Go to today"
        disabled={date === today.value}
        onClick={() => replaceRoute(paths.today())}
      >
        <TodayIcon />
      </button>
    </div>
  );
}

/** The meals of one day: from its start to the start of the next day. */
export function dayQuery(date: string): { since: number; until: number } {
  return { since: startOfDate(date), until: startOfDate(addDays(date, 1)) };
}

/** The day: its chart against the goals, its meals newest first, and the quick buttons. */
export function DayScreen({ date }: { date: string }) {
  const query = useMemo(() => dayQuery(date), [date]);
  const { snapshot, failure, reload } = useSnapshot(query);
  const foods = useMemo(() => snapshot && buildFoodTable(snapshot.foods), [snapshot]);
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  if (!snapshot || !foods) return null;

  const { goals } = snapshot;
  const buttons = snapshot.preferences.quick_buttons;
  // Newest first: the meal just logged is right under the chart.
  const meals = mealsOn(snapshot.meals, date).reverse();

  // Each quick button is 56 px high with 12 px between: the list leaves that much room.
  const stack = buttons.length * 68;
  return (
    <div class="day" style={{ '--quick-stack': `${stack}px` }}>
      <DayChart
        goals={goals}
        taken={dayTotals(foods, snapshot.meals, date)}
        hidden={snapshot.preferences.hidden_nutrients}
      />
      {!hasGoals(goals) && (
        <button type="button" class="button link" onClick={() => navigate(paths.goals())}>
          Set daily goals
        </button>
      )}

      <ul class="meal-list">
        {meals.length === 0 && <li class="empty">No meals.</li>}
        {meals.map((meal) => (
          <li key={meal.id}>
            <MealRow
              time={localMinuteOf(meal.consumed_at).slice(11)}
              totals={ingredientsTotals(foods, meal.ingredients)}
              goals={goals}
              open={() => navigate(paths.meal(meal.id))}
            />
          </li>
        ))}
      </ul>

      <QuickButtons buttons={buttons} foods={foods} date={date} />
    </div>
  );
}

/** What a quick button does, for screen readers: `water · 250 ml`, or `New meal`. */
export function quickButtonName(button: QuickButton, foods: FoodTable): string {
  const ingredient = button.ingredient;
  if (!ingredient) return 'New meal';
  const food = foods.get(ingredient.food_id);
  if (!food) return 'New meal';
  const unit = unitOf(foods, ingredient);
  return `${food.label} · ${formatNumber(ingredient.amount, 3)} ${unit.label}`;
}

/**
 * The quick buttons, round and stacked in the bottom-right corner (from the preferences): each
 * opens a new meal for the day on screen, empty or with its food.
 */
function QuickButtons({
  buttons,
  foods,
  date,
}: {
  buttons: readonly QuickButton[];
  foods: FoodTable;
  date: string;
}) {
  if (buttons.length === 0) return null;
  return (
    <nav class="quick-buttons" aria-label="Quick buttons">
      {buttons.map((button, i) => (
        <button
          key={i}
          type="button"
          // A button shows its own label, also when its food is deleted (docs/ui-0.3.md).
          class={`quick-button ${charCount(button.label) === 1 ? 'round' : 'pill'}`}
          aria-label={`${button.label}: ${quickButtonName(button, foods)}`}
          onClick={() => startMeal(date, button.ingredient ? [button.ingredient] : [])}
        >
          {button.label}
        </button>
      ))}
    </nav>
  );
}

function MealRow(props: { time: string; totals: Totals; goals: Goals; open: () => void }) {
  const { time, totals, goals, open } = props;
  return (
    <button
      type="button"
      class="meal-row"
      aria-label={`${time}, ${mealSummary(totals, goals)}`}
      onClick={open}
    >
      <span class="meal-time">{time}</span>
      <MealValues n={totals} goals={goals} />
    </button>
  );
}
