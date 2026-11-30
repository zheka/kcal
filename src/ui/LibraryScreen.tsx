import { useMemo, useState } from 'preact/hooks';
import { foodsByName, matchFoods, scanMatch } from '../core/foods';
import { buildFoodTable, type FoodEntry } from '../core/nutrition';
import { foodPath, startFood } from './drafts';
import { ReadFailed } from './ReadFailed';
import { navigate } from './router';
import { ScanButton } from './ScanButton';
import { foodSummary, ScanChoice } from './ScanChoice';
import { isAppFailure } from './shell';
import { useSnapshot } from './snapshot';

const NO_MEALS = { ids: [] };

/** All foods by name, deleted ones last; tap one to edit it. A scan opens its food. */
export function LibraryScreen() {
  const { snapshot, failure, reload } = useSnapshot(NO_MEALS);
  const foods = useMemo(() => snapshot && buildFoodTable(snapshot.foods), [snapshot]);
  const [text, setText] = useState('');
  const [choice, setChoice] = useState<{ code: string; foods: FoodEntry[] }>();
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  if (!foods) return null;

  const all = foodsByName(foods);
  const shown = matchFoods(all, text);
  const open = (food: FoodEntry) => navigate(foodPath(food.id));

  function scanned(code: string) {
    const match = scanMatch(foods!, code);
    if (match.kind === 'none') startFood({ barcode: code });
    else if (match.kind === 'one') open(match.food);
    else setChoice({ code, foods: match.foods });
  }

  return (
    <div class="library">
      <div class="actions">
        <button
          type="button"
          class="button primary"
          onClick={() => startFood(text.trim() ? { name: text.trim() } : {})}
        >
          ＋ Food
        </button>
      </div>
      <div class="input-with-action">
        <input
          class="input"
          type="search"
          aria-label="Search foods"
          placeholder="Search…"
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <ScanButton onCode={scanned} />
      </div>
      {all.length === 0 && <p class="empty">No foods yet.</p>}
      <ul class="food-list">
        {shown.map((food) => (
          <li key={food.id}>
            <button
              type="button"
              class={food.deleted ? 'food-row deleted' : 'food-row'}
              onClick={() => open(food)}
            >
              <span class="food-name">{food.label}</span>
              <span class="food-per100">{foodSummary(food)}</span>
            </button>
          </li>
        ))}
      </ul>
      {choice && (
        <ScanChoice
          code={choice.code}
          foods={choice.foods}
          onChoose={(food) => {
            setChoice(undefined);
            open(food);
          }}
          onCancel={() => setChoice(undefined)}
        />
      )}
    </div>
  );
}
