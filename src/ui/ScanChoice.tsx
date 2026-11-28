import { formatNutrient } from '../core/format';
import type { FoodEntry } from '../core/nutrition';
import { Popup } from './Popup';

/**
 * The popup of a search scan (docs/ui-0.3.md, Scans): the foods that have the barcode, live
 * first, to choose one; or Cancel.
 */
export function ScanChoice({
  code,
  foods,
  onChoose,
  onCancel,
}: {
  code: string;
  foods: readonly FoodEntry[];
  onChoose: (food: FoodEntry) => void;
  onCancel: () => void;
}) {
  return (
    <Popup title={`Foods with ${code}`}>
      <ul class="food-list">
        {foods.map((food) => (
          <li key={food.id}>
            <button
              type="button"
              class={food.deleted ? 'food-row deleted' : 'food-row'}
              onClick={() => onChoose(food)}
            >
              <span class="food-name">{food.label}</span>
              <span class="food-per100">{foodSummary(food)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div class="actions">
        <button type="button" class="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Popup>
  );
}

/** What a food gives per 100 of its base: `143 kcal · 13 g protein / 100 g`. */
export function foodSummary(food: FoodEntry): string {
  const n = food.portion(undefined, 100)!;
  const parts = [formatNutrient(n.kcal, 'kcal'), formatNutrient(n.protein_g, 'protein_g')];
  if (n.water_ml > 0) parts.push(formatNutrient(n.water_ml, 'water_ml'));
  return `${parts.join(' · ')} / 100 ${food.base}`;
}
