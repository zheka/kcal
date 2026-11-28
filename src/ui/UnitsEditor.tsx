import type { Base } from '../config';
import { shownName } from '../core/nutrition';
import type { UnitDraft } from '../core/foodDraft';
import { CloseIcon } from './icons';

interface Props {
  /** The base of the food, as the g | ml switch gives it: the rows show it as text. */
  base: Base;
  /** For a unit without a name: the pickers show the food's name. */
  foodName: string;
  /** The units of the draft, in their order, live and deleted. */
  units: readonly UnitDraft[];
  /** A changed unit (name or size). */
  onChange: (unit: UnitDraft) => void;
  /** ＋ Add unit. */
  onAdd: () => void;
  /** × on a unit. */
  onRemove: (id: string) => void;
  /** By `unit.<id>`. */
  errors: ReadonlyMap<string, string>;
  warnings: ReadonlyMap<string, string>;
}

/**
 * The units of a food (docs/ui-0.3.md, The food form): a row for each live unit, `1 [name] =
 * [size] g ×`, then ＋ Add unit, then each deleted unit as a line of text.
 */
export function UnitsEditor({
  base,
  foodName,
  units,
  onChange,
  onAdd,
  onRemove,
  errors,
  warnings,
}: Props) {
  const live = units.filter((u) => u.deleted_at === undefined);
  const deleted = units.filter((u) => u.deleted_at !== undefined);
  return (
    <div class="units">
      {live.map((unit) => {
        const key = `unit.${unit.id}`;
        const message = errors.get(key) ?? warnings.get(key);
        return (
          <div class="unit-row" key={unit.id}>
            <div class="unit-fields">
              <span class="unit-one">1</span>
              <input
                class="input"
                aria-label="Unit name"
                placeholder="slice"
                value={unit.name}
                onInput={(e) => onChange({ ...unit, name: e.currentTarget.value })}
              />
              <span>=</span>
              <input
                class="input number"
                aria-label={`Size of 1 ${unit.name || 'unit'}`}
                inputMode="decimal"
                placeholder="30"
                value={unit.sizeText}
                onInput={(e) => onChange({ ...unit, sizeText: e.currentTarget.value })}
              />
              <span>{base}</span>
              <button
                type="button"
                class="icon-button"
                aria-label={`Delete unit ${unit.name}`}
                onClick={() => onRemove(unit.id)}
              >
                <CloseIcon />
              </button>
            </div>
            {message && <p class={errors.has(key) ? 'error' : 'warning'}>{message}</p>}
          </div>
        );
      })}
      <button type="button" class="button link" onClick={onAdd}>
        ＋ Add unit
      </button>
      {deleted.map((unit) => (
        <p class="unit-deleted" key={unit.id}>
          {shownName(unit.name || foodName, true)} · {unit.sizeText} {base}
        </p>
      ))}
    </div>
  );
}
