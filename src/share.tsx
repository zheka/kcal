import { render } from 'preact';
import { foodsWithBarcode, liveFirst } from './core/foods';
import { buildFoodTable, type FoodEntry, type FoodTable } from './core/nutrition';
import { readSharedFood, sharedDraft, type SharedFood } from './core/sharedFood';
import { nameKey } from './core/text';
import type { Food } from './core/types';
import { takeShares, type Share } from './data/inbox';
import type { Store } from './data/store';
import { keepDraft } from './ui/drafts';
import { Popup } from './ui/Popup';
import { navigate, paths } from './ui/router';
import { foodSummary } from './ui/ScanChoice';

/**
 * All of the app's code for shares from other apps (docs/share-target.md). The service worker
 * keeps a share in the inbox and starts the app; here the app takes it. A food as JSON opens a
 * food form with it, unsaved: a new food, or one already in the library, picked in a popup. Any
 * other share gets a popup that says sharing failed.
 */
export async function receiveShares(store: Store): Promise<void> {
  const taken = await takeShares();
  if (!taken.ok) {
    showFailed();
    return;
  }
  // The newest share is the one just made; any older one was left by a failed start.
  const share = taken.value.at(-1);
  if (share) await openShare(share, store);
}

/** The shared text: the text field, else a file's text (a .json from Files), else the title. */
async function textOf(share: Share): Promise<string> {
  if (share.text.trim()) return share.text;
  const file = share.files[0];
  if (file) return file.text();
  return share.title;
}

export async function openShare(share: Share, store: Store): Promise<void> {
  const shared = readSharedFood(await textOf(share));
  if (!shared) {
    showFailed();
    return;
  }
  const read = await store.read({ ids: [] });
  if (!read.ok) {
    showFailed();
    return;
  }
  const foods = read.value.foods;
  const found = matches(buildFoodTable(foods), shared);
  if (found.length === 0) {
    open(shared, undefined, store);
    return;
  }
  showPopup((close) => (
    <SharedChoice
      foods={found}
      onChoose={(entry) => {
        close();
        open(
          shared,
          foods.find((f) => f.id === entry.id),
          store,
        );
      }}
      onNew={() => {
        close();
        open(shared, undefined, store);
      }}
      onCancel={close}
    />
  ));
}

/** The foods that a shared food may be: those with its barcode, else those of its name. */
function matches(table: FoodTable, shared: SharedFood): FoodEntry[] {
  const byCode = shared.barcode ? foodsWithBarcode(table, shared.barcode) : [];
  if (byCode.length > 0) return byCode;
  const key = nameKey(shared.name);
  return liveFirst([...table.values()].filter((f) => nameKey(f.food.name) === key));
}

/** Opens the form of `stored` (or of a new food) with the shared values, unsaved. */
function open(shared: SharedFood, stored: Food | undefined, store: Store): void {
  const path = stored ? paths.food(stored.id) : paths.newFood();
  keepDraft(path, sharedDraft(shared, stored, store.newId));
  navigate(path);
}

function SharedChoice({
  foods,
  onChoose,
  onNew,
  onCancel,
}: {
  foods: readonly FoodEntry[];
  onChoose: (food: FoodEntry) => void;
  onNew: () => void;
  onCancel: () => void;
}) {
  return (
    <Popup title="Already in the library?">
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
        <button type="button" class="button primary" onClick={onNew}>
          New food
        </button>
        <button type="button" class="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Popup>
  );
}

function showFailed(): void {
  showPopup((close) => (
    <Popup title="Sharing failed">
      <p>What was shared is not a food that kcal can use.</p>
      <button type="button" class="button primary" onClick={close}>
        OK
      </button>
    </Popup>
  ));
}

/** A popup over the app, an element of its own: the app's screens know nothing of it. */
function showPopup(content: (close: () => void) => preact.JSX.Element): void {
  const host = document.createElement('div');
  document.body.append(host);
  const close = () => {
    render(null, host);
    host.remove();
  };
  render(content(close), host);
}
