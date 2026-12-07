import { useState } from 'preact/hooks';
import { foodsByRecency, pickIngredient, scanMatch } from '../core/foods';
import { parseNumber } from '../core/format';
import { ingredientRow, type IngredientRow } from '../core/mealDraft';
import type { FoodEntry, FoodTable } from '../core/nutrition';
import { nameKey } from '../core/text';
import type { Goals, Meal } from '../core/types';
import { FoodPicker } from './FoodPicker';
import { MealValues } from './MealValues';
import { CloseIcon } from './icons';
import { ScanChoice } from './ScanChoice';

interface Props {
  /** The foods as the meal's draft sees them: stored, with the ones it makes or changes. */
  foods: FoodTable;
  /** Which values a food's line shows: those of the meal rows. */
  goals: Goals;
  /** The meals that the screen read: recent foods first, and their last amounts. */
  meals: readonly Meal[];
  rows: IngredientRow[];
  onChange: (rows: IngredientRow[]) => void;
  /** Foods that the draft made, not stored yet: marked new. */
  isNew: (foodId: string) => boolean;
  /** Stored foods that the draft changed: marked changed. */
  isChanged: (foodId: string) => boolean;
  /** Starts a new food with this name, for the meal. */
  onCreateFood: (name: string) => void;
  /** Starts a new food for a scanned barcode that no food has, for the meal. */
  onCreateFromBarcode: (code: string) => void;
  /** Opens a food of the meal to edit it, for the meal: its changes are saved with the meal. */
  onOpenFood: (foodId: string) => void;
  /** By `row.<key>`. */
  errors: ReadonlyMap<string, string>;
}

/** The ingredients of a meal: rows edited inline, and a picker to add more. */
export function IngredientsEditor({
  foods,
  goals,
  meals,
  rows,
  onChange,
  isNew,
  isChanged,
  onCreateFood,
  onCreateFromBarcode,
  onOpenFood,
  errors,
}: Props) {
  const [choice, setChoice] = useState<{ code: string; foods: FoodEntry[] }>();

  const change = (key: string, patch: Partial<IngredientRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (food: FoodEntry) => onChange([...rows, ingredientRow(pickIngredient(meals, food))]);

  function scanned(code: string) {
    const match = scanMatch(foods, code);
    if (match.kind === 'none') onCreateFromBarcode(code);
    else if (match.kind === 'one') add(match.food);
    else setChoice({ code, foods: match.foods });
  }

  return (
    <div class="ingredients">
      {rows.length === 0 && <p class="empty">No ingredients yet.</p>}
      {rows.map((row) => {
        const food = foods.get(row.food_id);
        if (!food) return null;
        const amount = parseNumber(row.amountText);
        const portion =
          amount === null ? undefined : food.portion(row.unit_key || undefined, amount);
        const error = errors.get(`row.${row.key}`);
        const status = isNew(food.id) ? 'new' : isChanged(food.id) ? 'changed' : undefined;
        return (
          <div class="ingredient" key={row.key}>
            <p class="ingredient-values">
              {status && <span class="food-status">{status} · </span>}
              {portion ? <MealValues n={portion} goals={goals} /> : '–'}
            </p>
            <div class="ingredient-main">
              <button
                type="button"
                class="field-button ingredient-food"
                aria-label={`Edit food ${food.food.name}`}
                onClick={() => onOpenFood(food.id)}
              >
                <span class="ingredient-name">{food.label}</span>
              </button>
              <input
                class={`input number ${error ? 'invalid' : ''}`}
                aria-label={`Amount of ${food.food.name}`}
                inputMode="decimal"
                enterKeyHint="done"
                value={row.amountText}
                onInput={(e) => change(row.key, { amountText: e.currentTarget.value })}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
              />
              <select
                class={`input ${food.units.find((u) => u.key === row.unit_key)?.unnamed ? 'unnamed' : ''}`}
                aria-label={`Unit of ${food.food.name}`}
                value={row.unit_key}
                onChange={(e) => change(row.key, { unit_key: e.currentTarget.value })}
              >
                {food.units.map((u) => (
                  <option key={u.key} value={u.key} class={u.unnamed ? 'unnamed' : ''}>
                    {u.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                class="icon-button"
                aria-label={`Remove ${food.food.name}`}
                onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
              >
                <CloseIcon />
              </button>
            </div>
            {error && <p class="error">{error}</p>}
          </div>
        );
      })}
      <FoodPicker
        foods={foodsByRecency(meals, foods)}
        onPick={add}
        onCreate={onCreateFood}
        nameTaken={(name) =>
          [...foods.values()].some((f) => nameKey(f.food.name) === nameKey(name))
        }
        onScan={scanned}
      />
      {choice && (
        <ScanChoice
          code={choice.code}
          foods={choice.foods}
          onChoose={(food) => {
            setChoice(undefined);
            add(food);
          }}
          onCancel={() => setChoice(undefined)}
        />
      )}
    </div>
  );
}
