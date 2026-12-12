import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BASES, NUTRIENT_LABEL, NUTRIENT_UNIT, NUTRIENTS, type Nutrient } from '../config';
import {
  attachBarcode,
  baseName,
  fillDraft,
  foodDraft,
  isEmptyDraft,
  newFoodDraft,
  readDraft,
  isAlcoholVol,
  removeUnit,
  type FoodDraft,
  type UnitDraft,
} from '../core/foodDraft';
import { foodsWithBarcode, matchOf } from '../core/foods';
import { normalizedJson } from '../core/canonical';
import { draftFoods, handBack, isMealDraft } from '../core/mealDraft';
import { buildFoodTable, type FoodEntry } from '../core/nutrition';
import { toTime } from '../core/time';
import type { Food, Time } from '../core/types';
import { formName, lookUpBarcode, type LookupResult } from '../data/openFoodFacts';
import { ConfirmButton } from './ConfirmButton';
import { dropDraft, eatFood, foodPath, keepDraft, loadDraft, type FoodStart } from './drafts';
import { useFormDraft } from './formDraft';
import { CloseIcon } from './icons';
import { Popup } from './Popup';
import { ReadFailed } from './ReadFailed';
import { goBack, paths, replaceRoute, today } from './router';
import { useSave } from './save';
import { ScanButton } from './ScanButton';
import { foodSummary, ScanChoice } from './ScanChoice';
import { isAppFailure } from './shell';
import { useSnapshot, useStore } from './snapshot';
import { UnitsEditor } from './UnitsEditor';

const NO_MEALS = { ids: [] };

/** The page of a barcode on Open Food Facts. */
export const offUrl = (code: string) =>
  `https://world.openfoodfacts.org/product/${encodeURIComponent(code)}`;

/** A food: `id` for a stored one, none for a new one (docs/ui-0.3.md, The food form). */
export function FoodScreen({ path, id }: { path: string; id?: string }) {
  const { snapshot, failure, reload } = useSnapshot(NO_MEALS);
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  if (!snapshot) return null;
  const stored = id === undefined ? undefined : snapshot.foods.find((f) => f.id === id);
  if (id !== undefined && !stored) return <p class="empty">This food does not exist.</p>;
  // A food for a meal sees the foods as that meal does: with the ones it makes or changes.
  const meal = mealOf(loadDraft(path));
  const mealDraft = meal === undefined ? undefined : loadDraft(meal);
  const foods = isMealDraft(mealDraft) ? draftFoods(snapshot.foods, mealDraft) : snapshot.foods;
  return <FoodForm path={path} stored={stored} foods={foods} meal={meal} />;
}

/** The meal that a food is for, from its start or its draft. */
function mealOf(kept: unknown): string | undefined {
  return (kept as FoodStart | FoodDraft | undefined)?.meal;
}

const isFoodDraft = (kept: unknown): boolean =>
  (kept as FoodDraft | undefined)?.kind === 'food-draft';

/** What happened to a scanned barcode, under the name. */
type ScanStatus =
  | { kind: 'looking'; code: string }
  | { kind: 'filled'; base: string }
  | { kind: 'failed'; code: string; result: LookupResult };

/** A scan that asks (docs/ui-0.3.md, Scans): the choice of a search, or that of a form with data. */
type Ask =
  | { kind: 'choose'; code: string; foods: FoodEntry[] }
  | { kind: 'fill'; code: string; foods: FoodEntry[] };

function FoodForm({
  path,
  stored,
  foods,
  meal,
}: {
  path: string;
  stored: Food | undefined;
  foods: Food[];
  /** The path of the meal that this food is for: Done hands it back. */
  meal: string | undefined;
}) {
  const store = useStore();
  const [draft, setDraft] = useFormDraft<FoodDraft>(
    path,
    (kept) => {
      const start = kept as FoodStart | undefined;
      const forMeal = start?.meal !== undefined && { meal: start.meal };
      // A stored food: as the meal has it, if it changed it.
      if (stored) return { ...foodDraft(start?.food ?? stored, stored), ...forMeal };
      if (start?.food) {
        // A new food of the meal, edited again: still new.
        const again = foodDraft(start.food);
        delete again.old;
        return { ...again, ...forMeal };
      }
      return {
        ...newFoodDraft(store.newId(), {
          ...(start?.name && { name: start.name }),
          ...(start?.barcode && { scan: start.barcode }),
        }),
        ...forMeal,
      };
    },
    isFoodDraft,
  );
  const [submitted, setSubmitted] = useState(false);
  const [scan, setScan] = useState<ScanStatus>();
  const [ask, setAsk] = useState<Ask>();
  const table = useMemo(() => buildFoodTable(foods), [foods]);
  const { save, busy, message, notice } = useSave({
    query: NO_MEALS,
    onSaved() {
      dropDraft(path);
      goBack(paths.library());
    },
    onMerge(snapshot, merged) {
      const mine = merged.foods?.find((f) => f.id === draft.id);
      const theirs = snapshot.foods.find((f) => f.id === draft.id);
      if (mine) setDraft(foodDraft(mine, theirs));
      setSubmitted(false);
    },
  });

  const openRef = useRef(true);
  useLayoutEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  /**
   * Back to the meal that this food is for, with `food_id` handed to its draft: the food that
   * this form made or edited (`food`, with `old`, its stored state), or a stored one that its
   * scan found. This form goes.
   */
  const backToMeal = useCallback(
    (meal: string, food_id: string, food?: Food, old?: Food) => {
      const kept = loadDraft(meal);
      if (isMealDraft(kept)) keepDraft(meal, handBack(kept, food_id, food, old));
      dropDraft(path);
      goBack(meal);
    },
    [path],
  );

  /** Drop this form and go to that food; for a meal: the food goes into the meal. */
  const open = useCallback(
    (food: FoodEntry) => {
      if (meal !== undefined) return backToMeal(meal, food.id);
      dropDraft(path);
      replaceRoute(foodPath(food.id));
    },
    [path, meal, backToMeal],
  );

  /** Fill the form from Open Food Facts and attach the barcode; on a failure, attach nothing. */
  const fill = useCallback(
    (code: string) => {
      setScan({ kind: 'looking', code });
      void lookUpBarcode(code).then((result) => {
        if (!openRef.current) return;
        if (result.kind !== 'found') return setScan({ kind: 'failed', code, result });
        const { data } = result;
        setDraft((d) =>
          attachBarcode(
            fillDraft(d, { name: formName(data), isMl: data.liquid, per100: data.per100 }),
            code,
          ),
        );
        setScan({ kind: 'filled', base: baseName(data.liquid) });
      });
    },
    [setDraft],
  );

  const scanned = useCallback(
    (code: string, current: FoodDraft) => {
      const others = foodsWithBarcode(table, code).filter((f) => f.id !== current.id);
      if (!isEmptyDraft(current)) return setAsk({ kind: 'fill', code, foods: others });
      const match = matchOf(others);
      if (match.kind === 'none') fill(code);
      else if (match.kind === 'one') open(match.food);
      else setAsk({ kind: 'choose', code, foods: match.foods });
    },
    [table, fill, open],
  );

  // A barcode that a search scanned: scan it in as if here, once.
  useEffect(() => {
    if (draft.scan === undefined) return;
    const { scan: code, ...rest } = draft;
    setDraft(rest);
    scanned(code, rest);
  }, [draft, setDraft, scanned]);

  if (notice) return notice;

  const check = readDraft(draft, foods);
  const { errors, warnings } = check;
  const base = baseName(draft.isMl);
  const isDeleted = draft.deleted_at !== undefined;
  const isStored = draft.old !== undefined;

  const set = (patch: Partial<FoodDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setValue = (n: Nutrient, text: string) =>
    setDraft((d) => ({ ...d, values: { ...d.values, [n]: text } }));
  const setUnit = (unit: UnitDraft) =>
    setDraft((d) => ({ ...d, units: d.units.map((u) => (u.id === unit.id ? unit : u)) }));

  /** Saves the food as typed, deleted or not; for a meal: hands it back. */
  function submit(deleted_at: Time | undefined) {
    const food = checked();
    if (!food) return;
    if (meal !== undefined) return backToMeal(meal, food.id, food, draft.old);
    const next: Food = { ...food };
    if (deleted_at === undefined) delete next.deleted_at;
    else next.deleted_at = deleted_at;
    save(draft.old ? { foods: [draft.old] } : {}, { foods: [next] });
  }

  /**
   * The food as typed, if it can go: an error stops it; so do warnings that the user has not
   * seen yet (the first tap shows them).
   */
  function checked(): Food | undefined {
    const seen = submitted;
    setSubmitted(true);
    if (!check.food || (warnings.size > 0 && !seen)) return undefined;
    return check.food;
  }

  /**
   * Eat: a new meal now with this food; the meal saves it if it is new or changed. A stored
   * food as it is stored goes at once: nothing to save, so its warnings do not stop it.
   */
  function eat() {
    const unchanged =
      draft.old !== undefined &&
      check.food !== undefined &&
      normalizedJson(check.food) === normalizedJson(draft.old);
    const food = unchanged ? check.food : checked();
    if (!food) return;
    dropDraft(path);
    eatFood(today.value, { id: food.id, food, ...(draft.old && { old: draft.old }) });
  }

  const show = (key: string) => {
    if (submitted && errors.has(key)) return <p class="error">{errors.get(key)}</p>;
    if (submitted && warnings.has(key)) return <p class="warning">{warnings.get(key)}</p>;
    return null;
  };

  return (
    <form
      class="form"
      onSubmit={(e) => {
        e.preventDefault();
        submit(draft.deleted_at);
      }}
    >
      {isDeleted && <p class="notice">This food is deleted. Meals that use it still count it.</p>}
      <div class="field">
        <label class="label" for="food-name">
          Name
        </label>
        <div class="input-with-action">
          <input
            id="food-name"
            class="input"
            value={draft.name}
            placeholder="e.g. Skyr natural"
            onInput={(e) => set({ name: e.currentTarget.value })}
          />
          <ScanButton onCode={(code) => scanned(code, draft)} />
        </div>
        {show('name')}
      </div>
      {scan && <ScanMessage status={scan} />}
      {draft.barcodes.length > 0 && (
        <ul class="barcodes">
          {draft.barcodes.map((code) => (
            <li class="barcode" key={code}>
              <a class="barcode-digits" href={offUrl(code)} target="_blank" rel="noreferrer">
                {code} ↗
              </a>
              <button
                type="button"
                class="icon-button"
                aria-label={`Detach barcode ${code}`}
                onClick={() => set({ barcodes: draft.barcodes.filter((c) => c !== code) })}
              >
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}

      <fieldset class="section">
        <legend class="label">Nutrients</legend>
        <div class="segmented" role="group" aria-label="Base">
          {BASES.map((b) => (
            <button
              key={b}
              type="button"
              class="segment"
              aria-pressed={base === b}
              onClick={() => set({ isMl: b === 'ml' })}
            >
              {b}
            </button>
          ))}
        </div>
        <p class="hint">g | ml: the values stay as typed.</p>
        <div class="basis-line">
          Per
          <input
            class="input number basis"
            aria-label="Per amount"
            inputMode="decimal"
            value={draft.basis}
            onInput={(e) => set({ basis: e.currentTarget.value })}
          />
          {base}
        </div>
        {show('basis')}
        <div class="nutrient-grid">
          {NUTRIENTS.map((n) => (
            <label class="field" key={n}>
              <span class="label">
                {NUTRIENT_LABEL[n]}
                {n !== 'kcal' && ` (${isAlcoholVol(n, draft.isMl) ? '% vol' : NUTRIENT_UNIT[n]})`}
              </span>
              <input
                class="input number"
                inputMode="decimal"
                value={draft.values[n]}
                onInput={(e) => setValue(n, e.currentTarget.value)}
              />
              {show(`value.${n}`)}
            </label>
          ))}
        </div>
        <p class="hint">Empty means not given; type 0 for none.</p>
        {show('values')}
      </fieldset>

      <fieldset class="section">
        <legend class="label">Units</legend>
        <UnitsEditor
          base={base}
          units={draft.units}
          onChange={setUnit}
          onAdd={() =>
            set({ units: [...draft.units, { id: store.newId(), name: '', sizeText: '' }] })
          }
          onRemove={(id) => setDraft((d) => removeUnit(d, id, toTime(new Date())))}
          errors={submitted ? errors : new Map()}
          warnings={submitted ? warnings : new Map()}
        />
      </fieldset>

      {message && <p class="error">{message}</p>}

      <div class="actions action-bar">
        <button type="submit" class="button primary" disabled={busy}>
          {meal === undefined ? 'Save' : 'Done'}
        </button>
        {meal === undefined && !isDeleted && (
          <button type="button" class="button" disabled={busy} onClick={eat}>
            Eat
          </button>
        )}
        {meal === undefined && isStored && !isDeleted && (
          <ConfirmButton
            class="push-right"
            label="Delete"
            confirmLabel="Tap again to delete"
            onConfirm={() => submit(toTime(new Date()))}
          />
        )}
        {meal === undefined && isDeleted && (
          <ConfirmButton
            class="push-right"
            label="Undelete"
            confirmLabel="Tap again to undelete"
            onConfirm={() => submit(undefined)}
          />
        )}
      </div>

      {ask?.kind === 'choose' && (
        <ScanChoice
          code={ask.code}
          foods={ask.foods}
          onChoose={open}
          onCancel={() => setAsk(undefined)}
        />
      )}
      {ask?.kind === 'fill' && (
        <ScanAsk
          code={ask.code}
          foods={ask.foods}
          onFill={() => {
            setAsk(undefined);
            fill(ask.code);
          }}
          onOpen={open}
          onIgnore={() => setAsk(undefined)}
        />
      )}
    </form>
  );
}

/**
 * A scan in a food form with data: fill this food from it, open a food that has the barcode
 * (this form goes), or ignore it.
 */
function ScanAsk({
  code,
  foods,
  onFill,
  onOpen,
  onIgnore,
}: {
  code: string;
  foods: readonly FoodEntry[];
  onFill: () => void;
  onOpen: (food: FoodEntry) => void;
  onIgnore: () => void;
}) {
  return (
    <Popup title={`Barcode ${code}`}>
      <div class="actions column">
        <button type="button" class="button primary" onClick={onFill}>
          Fill this food from it
        </button>
      </div>
      {foods.length > 0 && (
        <ul class="food-list">
          {foods.map((food) => (
            <li key={food.id}>
              <button
                type="button"
                class={food.deleted ? 'food-row deleted' : 'food-row'}
                onClick={() => onOpen(food)}
              >
                <span class="food-name">{food.label}</span>
                <span class="food-per100">{foodSummary(food)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="actions">
        <button type="button" class="button" onClick={onIgnore}>
          Ignore
        </button>
      </div>
    </Popup>
  );
}

function ScanMessage({ status }: { status: ScanStatus }) {
  if (status.kind === 'looking') return <p class="notice">Looking up {status.code}…</p>;
  if (status.kind === 'filled') {
    return (
      <p class="notice">
        Filled from Open Food Facts, per 100 {status.base}: check the values against the label.
      </p>
    );
  }
  const { code, result } = status;
  const why =
    result.kind === 'not-found'
      ? `${code} is not in Open Food Facts`
      : result.kind === 'offline'
        ? `Offline: could not look up ${code}`
        : 'Could not reach Open Food Facts';
  return <p class="notice">{why}. The barcode is not attached.</p>;
}
