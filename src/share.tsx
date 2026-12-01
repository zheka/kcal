import { render } from 'preact';
import { buildFoodTable, type FoodEntry } from './core/nutrition';
import {
  libraryMatches,
  readShared,
  sharedDraft,
  type SharedFood,
  type SharedMeal,
} from './core/sharedFood';
import { sharedMealDraft } from './core/sharedMeal';
import { localMinute } from './core/time';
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
 * food form with it, unsaved: a new food, or one already in the library, picked in a popup. A
 * meal as JSON opens a new meal (now) with its foods, unsaved; a popup names the foods it left
 * out. Any other share gets a popup that says sharing failed.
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
  const shared = readShared(await textOf(share));
  if (!shared) {
    showFailed();
    return;
  }
  const read = await store.read({ ids: [] });
  if (!read.ok) {
    showFailed();
    return;
  }
  if (shared.kind === 'meal') openMeal(shared.meal, read.value.foods, store);
  else openFood(shared.food, read.value.foods, store);
}

/** A new meal, now, with the shared foods; a popup names those left out. */
function openMeal(meal: SharedMeal, foods: Food[], store: Store): void {
  const { draft, bad } = sharedMealDraft(meal, foods, localMinute(new Date()), store.newId);
  if (draft.rows.length === 0) {
    showFailed();
    return;
  }
  const path = paths.newMeal();
  keepDraft(path, draft);
  navigate(path);
  if (bad.length > 0) showLeftOut(bad);
}

function openFood(shared: SharedFood, foods: Food[], store: Store): void {
  const found = libraryMatches(buildFoodTable(foods), shared);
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

function showLeftOut(names: string[]): void {
  showPopup((close) => (
    <Popup title="Some foods left out">
      <div class="popup-text">
        <p>These are not foods that kcal can use:</p>
        <ul class="popup-list">
          {names.map((name, i) => (
            <li key={i}>{name}</li>
          ))}
        </ul>
      </div>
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
