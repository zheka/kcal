import { useState } from 'preact/hooks';
import { BASES } from '../config';
import { foodsByRecency, pickIngredient, scanMatch } from '../core/foods';
import { roundStored } from '../core/decimal';
import { formatNutrientValue, parseNumber } from '../core/format';
import { ingredientRow, type IngredientRow } from '../core/mealDraft';
import type { FoodEntry, FoodTable } from '../core/nutrition';
import { cleanText, nameKey } from '../core/text';
import type { FoodUnit, Meal } from '../core/types';
import { FoodPicker } from './FoodPicker';
import { CloseIcon } from './icons';
import { ScanChoice } from './ScanChoice';

interface Props {
  /** The foods as the meal's draft sees them: stored, with the ones it makes or changes. */
  foods: FoodTable;
  /** The meals that the screen read: recent foods first, and their last amounts. */
  meals: readonly Meal[];
  rows: IngredientRow[];
  onChange: (rows: IngredientRow[]) => void;
  /** Foods that the draft made, not stored yet: marked new. */
  isNew: (foodId: string) => boolean;
  /** Units that the draft added to stored foods: marked new. */
  newUnits: ReadonlySet<string>;
  /** Starts a new food with this name, for the meal. */
  onCreateFood: (name: string) => void;
  /** Starts a new food for a scanned barcode that no food has, for the meal. */
  onCreateFromBarcode: (code: string) => void;
  /** Opens a new food of the draft to edit it. */
  onOpenNew: (foodId: string) => void;
  /** Adds a unit to a food: saved with the meal. */
  onAddUnit: (foodId: string, unit: FoodUnit) => void;
  newId: () => string;
  /** By `row.<key>`. */
  errors: ReadonlyMap<string, string>;
}

const NEW_UNIT = '__new__';

/** The ingredients of a meal: rows edited inline, and a picker to add more. */
export function IngredientsEditor({
  foods,
  meals,
  rows,
  onChange,
  isNew,
  newUnits,
  onCreateFood,
  onCreateFromBarcode,
  onOpenNew,
  onAddUnit,
  newId,
  errors,
}: Props) {
  const [newUnitFor, setNewUnitFor] = useState<string | null>(null);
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
        const kcal = portion ? formatNutrientValue(portion.kcal, 'kcal') : '–';
        const error = errors.get(`row.${row.key}`);
        return (
          <div class="ingredient" key={row.key}>
            <div class="ingredient-main">
              <div class="ingredient-text">
                <span class="ingredient-title">
                  <span class="ingredient-name">{food.label}</span>
                  {isNew(food.id) && (
                    <button
                      type="button"
                      class="new-badge"
                      aria-label={`Edit new food ${food.food.name}`}
                      onClick={() => onOpenNew(food.id)}
                    >
                      new
                    </button>
                  )}
                </span>
                <span class="ingredient-kcal">{kcal} kcal</span>
              </div>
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
                onChange={(e) => {
                  const unit = e.currentTarget.value;
                  if (unit === NEW_UNIT) {
                    setNewUnitFor(row.key);
                    e.currentTarget.value = row.unit_key;
                  } else {
                    change(row.key, { unit_key: unit });
                  }
                }}
              >
                {food.units.map((u) => (
                  <option key={u.key} value={u.key} class={u.unnamed ? 'unnamed' : ''}>
                    {u.id !== undefined && newUnits.has(u.id) ? `${u.label} (new)` : u.label}
                  </option>
                ))}
                <option value={NEW_UNIT}>＋ new unit…</option>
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
            {newUnitFor === row.key && (
              <NewUnitForm
                food={food}
                newId={newId}
                onAdd={(unit) => {
                  setNewUnitFor(null);
                  onAddUnit(food.id, unit);
                  change(row.key, { unit_key: unit.id, amountText: '1' });
                }}
                onCancel={() => setNewUnitFor(null)}
              />
            )}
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

/**
 * A new unit of a food, right from an ingredient row: `1 [name] = [size] g`. It is saved with
 * the meal. The size must be more than 0; an empty name, or one that the food has, is a warning
 * (the second tap adds it), as in the food form.
 */
function NewUnitForm({
  food,
  newId,
  onAdd,
  onCancel,
}: {
  food: FoodEntry;
  newId: () => string;
  onAdd: (unit: FoodUnit) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [sizeText, setSizeText] = useState('');
  const [message, setMessage] = useState<{ text: string; warning: boolean }>();
  /** The name that the last warning was about: a second tap with it adds the unit. */
  const [warned, setWarned] = useState<string>();

  function add() {
    const unitName = cleanText(name);
    const parsed = parseNumber(sizeText);
    const size = parsed === null ? null : roundStored(parsed);
    if (size === null || size <= 0) {
      return setMessage({ text: `Add the size in ${food.base}: more than 0`, warning: false });
    }
    const live = food.units.filter((u) => u.id !== undefined && !u.deleted);
    const warning = !unitName
      ? ''
      : BASES.some((b) => b === nameKey(unitName))
        ? 'g and ml are the base units: use another name'
        : live.some((u) => nameKey(u.name) === nameKey(unitName))
          ? 'Another unit has this name'
          : '';
    if (warning && warned !== unitName) {
      setWarned(unitName);
      return setMessage({ text: warning, warning: true });
    }
    onAdd({ id: newId(), name: unitName, amount_in_base: size });
  }

  return (
    <div class="new-unit">
      <div class="new-unit-head">
        <span class="label">New unit of {food.food.name}</span>
        <button
          type="button"
          class="icon-button"
          aria-label={`Close new unit of ${food.food.name}`}
          onClick={onCancel}
        >
          <CloseIcon />
        </button>
      </div>
      <div class="unit-fields new">
        <span class="unit-one">1</span>
        <input
          class="input"
          aria-label="New unit name"
          placeholder="cup"
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <span>=</span>
        <input
          class="input number"
          aria-label="New unit size"
          inputMode="decimal"
          placeholder="250"
          value={sizeText}
          onInput={(e) => setSizeText(e.currentTarget.value)}
        />
        <span>{food.base}</span>
      </div>
      {message && <p class={message.warning ? 'warning' : 'error'}>{message.text}</p>}
      <div class="actions">
        <button type="button" class="button primary" onClick={add}>
          Add unit
        </button>
      </div>
    </div>
  );
}
