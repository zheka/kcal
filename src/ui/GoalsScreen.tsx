import { useState } from 'preact/hooks';
import { NUTRIENT_LABEL, NUTRIENT_UNIT, NUTRIENTS, type Nutrient } from '../config';
import { roundStored } from '../core/decimal';
import { formatNumber, parseNumber } from '../core/format';
import type { Goals, Nutrients, Preferences } from '../core/types';
import { dropDraft } from './drafts';
import { useFormDraft } from './formDraft';
import { ReadFailed } from './ReadFailed';
import { goBack, paths } from './router';
import { useSave } from './save';
import { isAppFailure } from './shell';
import { useSnapshot } from './snapshot';

type Side = 'at_least' | 'at_most';
const SIDES: readonly Side[] = ['at_least', 'at_most'];
type Texts = Record<Side, Record<Nutrient, string>>;

interface Draft {
  /** The goals as the form opened them (or as the last merge gave them). */
  old: Goals;
  texts: Texts;
  /** The preferences, likewise: the form changes only their `hidden_nutrients`. */
  oldPreferences: Preferences;
  /** The nutrients whose chart bars are hidden, in display order. */
  hidden: Nutrient[];
}

const NO_MEALS = { ids: [] };

function textsOf(goals: Goals): Texts {
  const side = (values: Nutrients) =>
    Object.fromEntries(
      NUTRIENTS.map((n) => [n, values[n] === undefined ? '' : formatNumber(values[n], 3)]),
    ) as Record<Nutrient, string>;
  return { at_least: side(goals.at_least), at_most: side(goals.at_most) };
}

const hiddenOf = (p: Preferences): Nutrient[] => p.hidden_nutrients ?? [];

/**
 * The preferences with these hidden nutrients, in display order; none: the field omitted, so
 * "none hidden" is stored one way.
 */
export function withHidden(p: Preferences, hidden: readonly Nutrient[]): Preferences {
  const list = NUTRIENTS.filter((n) => hidden.includes(n));
  const next: Preferences = { ...p, hidden_nutrients: list };
  if (list.length === 0) delete next.hidden_nutrients;
  return next;
}

/** The goals of the texts, and why a text is not a goal (by side and nutrient). */
export function readGoals(texts: Texts): { goals: Goals; errors: Map<string, string> } {
  const goals: Goals = { at_least: {}, at_most: {} };
  const errors = new Map<string, string>();
  for (const side of SIDES) {
    for (const n of NUTRIENTS) {
      const text = texts[side][n];
      if (text.trim() === '') continue;
      const x = parseNumber(text);
      if (x === null) errors.set(`${side}.${n}`, 'Not a number');
      else goals[side][n] = roundStored(x);
    }
  }
  for (const n of NUTRIENTS) {
    const min = goals.at_least[n];
    const max = goals.at_most[n];
    if (min !== undefined && max !== undefined && min > max) {
      errors.set(`at_most.${n}`, 'Less than at least');
    }
  }
  return { goals, errors };
}

/**
 * The goals: at least and at most for each nutrient; one record for every day. A tap on a
 * nutrient's name shows or hides its bar in the day chart (preferences, not goals).
 */
export function GoalsScreen({ path }: { path: string }) {
  const { snapshot, failure, reload } = useSnapshot(NO_MEALS);
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  if (!snapshot) return null;
  return <GoalsForm path={path} goals={snapshot.goals} preferences={snapshot.preferences} />;
}

function GoalsForm({
  path,
  goals,
  preferences,
}: {
  path: string;
  goals: Goals;
  preferences: Preferences;
}) {
  const [draft, setDraft] = useFormDraft<Draft>(path, () => ({
    old: goals,
    texts: textsOf(goals),
    oldPreferences: preferences,
    hidden: hiddenOf(preferences),
  }));
  const { save, busy, message, notice } = useSave({
    query: NO_MEALS,
    onSaved() {
      dropDraft(path);
      goBack(paths.today());
    },
    onMerge(snapshot, merged) {
      setDraft({
        old: snapshot.goals,
        texts: textsOf(merged.goals ?? snapshot.goals),
        oldPreferences: snapshot.preferences,
        hidden: hiddenOf(merged.preferences ?? snapshot.preferences),
      });
    },
  });
  const [submitted, setSubmitted] = useState(false);
  const { goals: next, errors } = readGoals(draft.texts);
  if (notice) return notice;

  const toggle = (n: Nutrient) =>
    setDraft((d) => ({
      ...d,
      hidden: d.hidden.includes(n) ? d.hidden.filter((x) => x !== n) : [...d.hidden, n],
    }));
  const setText = (side: Side, n: Nutrient, text: string) =>
    setDraft((d) => ({ ...d, texts: { ...d.texts, [side]: { ...d.texts[side], [n]: text } } }));

  return (
    <form
      class="form"
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (errors.size > 0) return;
        const prefs = withHidden(draft.oldPreferences, draft.hidden);
        // The preferences only when changed: a quick button edited elsewhere is no conflict.
        const changed = hiddenOf(prefs).join() !== hiddenOf(draft.oldPreferences).join();
        save(
          { goals: draft.old, ...(changed && { preferences: draft.oldPreferences }) },
          { goals: next, ...(changed && { preferences: prefs }) },
        );
      }}
    >
      <p class="hint">
        Leave a field empty for no goal. The goals apply to every day, the days before too. Tap a
        name to show or hide its bar in the chart.
      </p>
      <div class="goal-grid">
        <span />
        <span class="label">At least</span>
        <span class="label">At most</span>
        {NUTRIENTS.map((n) => (
          <GoalRow
            key={n}
            n={n}
            texts={draft.texts}
            errors={submitted ? errors : new Map()}
            onText={setText}
            shown={!draft.hidden.includes(n)}
            onToggle={toggle}
          />
        ))}
      </div>
      {message && <p class="error">{message}</p>}
      <div class="actions action-bar">
        <button type="submit" class="button primary" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}

function GoalRow({
  n,
  texts,
  errors,
  onText,
  shown,
  onToggle,
}: {
  n: Nutrient;
  texts: Texts;
  errors: Map<string, string>;
  onText: (side: Side, n: Nutrient, text: string) => void;
  /** Its bar shows in the chart. */
  shown: boolean;
  onToggle: (n: Nutrient) => void;
}) {
  const name = `${NUTRIENT_LABEL[n]}${n === 'kcal' ? '' : ` (${NUTRIENT_UNIT[n]})`}`;
  return (
    <>
      {/* Pressed: its bar shows in the chart. */}
      <button
        type="button"
        class={`field-button goal-name nutrient-${n}`}
        aria-pressed={shown}
        title={shown ? 'Shown in the chart' : 'Hidden in the chart'}
        onClick={() => onToggle(n)}
      >
        {name}
      </button>
      {SIDES.map((side) => {
        const error = errors.get(`${side}.${n}`);
        return (
          <div class="goal-cell" key={side}>
            <input
              class="input number"
              inputMode="decimal"
              aria-label={`${name}, ${side === 'at_least' ? 'at least' : 'at most'}`}
              placeholder="—"
              value={texts[side][n]}
              onInput={(e) => onText(side, n, e.currentTarget.value)}
            />
            {error && <p class="error">{error}</p>}
          </div>
        );
      })}
    </>
  );
}
