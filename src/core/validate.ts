import { isValidTime } from './time';
import { NUTRIENT_FIELDS, type Entities, type Food } from './types';

/**
 * The checks of the stored data (docs/storage.md): the shape of each record, that a food keeps
 * its units, and that each ingredient's food and unit resolve. Pure functions: each gives the
 * list of problems it finds, each saying where; an empty list means valid. Nothing is fixed.
 */

type Rec = Record<string, unknown>;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Not given: absent, or `undefined`. */
const given = (rec: Rec, key: string) => rec[key] !== undefined;

class Checker {
  readonly problems: string[] = [];

  problem(where: string, what: string): void {
    this.problems.push(`${where}: ${what}`);
  }

  /** An object with only these fields (the required ones present), or null. */
  record(
    value: unknown,
    where: string,
    required: readonly string[],
    optional: readonly string[] = [],
  ): Rec | null {
    if (!isRecord(value)) {
      this.problem(where, 'must be an object');
      return null;
    }
    for (const key of Object.keys(value)) {
      if (given(value, key) && !required.includes(key) && !optional.includes(key)) {
        this.problem(where, `unknown field "${key}"`);
      }
    }
    for (const key of required) {
      if (!given(value, key)) this.problem(where, `missing ${key}`);
    }
    return value;
  }

  /** A list, or null. */
  list(value: unknown, where: string): unknown[] | null {
    if (value === undefined) return null; // reported as missing by `record`
    if (Array.isArray(value)) return value;
    this.problem(where, 'must be a list');
    return null;
  }

  /** A non-empty string, where given. */
  nonEmpty(rec: Rec, key: string, where: string): void {
    const value = rec[key];
    if (value !== undefined && (typeof value !== 'string' || value === '')) {
      this.problem(where, `${key} must be a non-empty string`);
    }
  }

  /** A string, where given. */
  string(rec: Rec, key: string, where: string): void {
    const value = rec[key];
    if (value !== undefined && typeof value !== 'string')
      this.problem(where, `${key} must be a string`);
  }

  /** A finite number more than 0, where given. */
  amount(rec: Rec, key: string, where: string): void {
    const value = rec[key];
    if (
      value !== undefined &&
      !(typeof value === 'number' && Number.isFinite(value) && value > 0)
    ) {
      this.problem(where, `${key} must be a number more than 0`);
    }
  }

  /** A time (`YYYY-MM-DDTHH:mm:ss.sss±HH:MM`), where given. */
  time(rec: Rec, key: string, where: string): void {
    const value = rec[key];
    if (value !== undefined && !isValidTime(value)) {
      this.problem(where, `${key} must be a time (YYYY-MM-DDTHH:mm:ss.sss±HH:MM)`);
    }
  }

  /** Nutrients: only nutrient fields, each a finite number, 0 or more. */
  nutrients(value: unknown, where: string): Rec | null {
    const rec = this.record(value, where, [], NUTRIENT_FIELDS);
    if (!rec) return null;
    for (const key of NUTRIENT_FIELDS) {
      const v = rec[key];
      if (v !== undefined && !(typeof v === 'number' && Number.isFinite(v) && v >= 0)) {
        this.problem(where, `${key} must be a number, 0 or more`);
      }
    }
    return rec;
  }

  ingredient(value: unknown, where: string): void {
    const rec = this.record(value, where, ['food_id', 'amount'], ['unit_id']);
    if (!rec) return;
    this.nonEmpty(rec, 'food_id', where);
    this.nonEmpty(rec, 'unit_id', where);
    this.amount(rec, 'amount', where);
  }

  food(value: unknown, where: string): void {
    const rec = this.record(
      value,
      where,
      ['id', 'name', 'barcodes', 'label', 'units'],
      ['deleted_at'],
    );
    if (!rec) return;
    this.nonEmpty(rec, 'id', where);
    this.string(rec, 'name', where);
    this.time(rec, 'deleted_at', where);

    this.list(rec.barcodes, `${where}.barcodes`)?.forEach((b, i) => {
      if (typeof b !== 'string' || b === '')
        this.problem(`${where}.barcodes[${i}]`, 'must be a non-empty string');
    });

    const label = this.record(rec.label, `${where}.label`, ['is_base_in_ml', 'per_100']);
    if (label) {
      if (given(label, 'is_base_in_ml') && typeof label.is_base_in_ml !== 'boolean') {
        this.problem(`${where}.label`, 'is_base_in_ml must be true or false');
      }
      if (given(label, 'per_100')) {
        const per100 = this.nutrients(label.per_100, `${where}.label.per_100`);
        if (per100 && !NUTRIENT_FIELDS.some((k) => given(per100, k))) {
          this.problem(`${where}.label.per_100`, 'must have 1 value or more');
        }
      }
    }

    const seen = new Set<string>();
    this.list(rec.units, `${where}.units`)?.forEach((u, i) => {
      const at = `${where}.units[${i}]`;
      const unit = this.record(u, at, ['id', 'name', 'amount_in_base'], ['deleted_at']);
      if (!unit) return;
      this.nonEmpty(unit, 'id', at);
      this.string(unit, 'name', at);
      this.amount(unit, 'amount_in_base', at);
      this.time(unit, 'deleted_at', at);
      if (typeof unit.id === 'string' && unit.id !== '') {
        if (seen.has(unit.id)) this.problem(at, `unit id ${unit.id} is used twice in this food`);
        seen.add(unit.id);
      }
    });
  }

  meal(value: unknown, where: string): void {
    const rec = this.record(value, where, ['id', 'consumed_at', 'ingredients'], ['deleted_at']);
    if (!rec) return;
    this.nonEmpty(rec, 'id', where);
    this.time(rec, 'consumed_at', where);
    this.time(rec, 'deleted_at', where);
    this.list(rec.ingredients, `${where}.ingredients`)?.forEach((ing, i) =>
      this.ingredient(ing, `${where}.ingredients[${i}]`),
    );
  }

  goals(value: unknown, where: string): void {
    const rec = this.record(value, where, ['at_least', 'at_most']);
    if (!rec) return;
    const atLeast = given(rec, 'at_least')
      ? this.nutrients(rec.at_least, `${where}.at_least`)
      : null;
    const atMost = given(rec, 'at_most') ? this.nutrients(rec.at_most, `${where}.at_most`) : null;
    if (!atLeast || !atMost) return;
    for (const key of NUTRIENT_FIELDS) {
      const low = atLeast[key];
      const high = atMost[key];
      if (typeof low === 'number' && typeof high === 'number' && low > high) {
        this.problem(where, `${key}: at_least (${low}) is more than at_most (${high})`);
      }
    }
  }

  preferences(value: unknown, where: string): void {
    const rec = this.record(value, where, ['quick_buttons'], ['hidden_nutrients']);
    if (!rec) return;
    const hidden = given(rec, 'hidden_nutrients')
      ? this.list(rec.hidden_nutrients, `${where}.hidden_nutrients`)
      : null;
    hidden?.forEach((n, i) => {
      const at = `${where}.hidden_nutrients[${i}]`;
      if (!NUTRIENT_FIELDS.includes(n as never))
        this.problem(at, `not a nutrient: ${JSON.stringify(n)}`);
      else if (hidden.indexOf(n) < i) this.problem(at, `${String(n)} is there twice`);
    });
    this.list(rec.quick_buttons, `${where}.quick_buttons`)?.forEach((b, i) => {
      const at = `${where}.quick_buttons[${i}]`;
      const button = this.record(b, at, ['label'], ['ingredient']);
      if (!button) return;
      this.string(button, 'label', at);
      if (given(button, 'ingredient')) this.ingredient(button.ingredient, `${at}.ingredient`);
    });
  }
}

/** Where a record of a list is: by its id, if it has one, else by its index. */
function at(list: string, value: unknown, index: number): string {
  const id = isRecord(value) ? value.id : undefined;
  return typeof id === 'string' && id !== '' ? `${list}[${id}]` : `${list}[${index}]`;
}

function run(check: (c: Checker) => void): string[] {
  const checker = new Checker();
  check(checker);
  return checker.problems;
}

export const checkFood = (value: unknown, where = 'food'): string[] =>
  run((c) => c.food(value, where));
export const checkMeal = (value: unknown, where = 'meal'): string[] =>
  run((c) => c.meal(value, where));
export const checkGoals = (value: unknown, where = 'goals'): string[] =>
  run((c) => c.goals(value, where));
export const checkPreferences = (value: unknown, where = 'preferences'): string[] =>
  run((c) => c.preferences(value, where));

/**
 * The shape of each record in some entities, and that no food or meal id is there twice.
 * Fields that are not given are not checked: `{}` is valid. Does not check references.
 */
export function checkEntities(value: unknown): string[] {
  return run((c) => {
    const rec = c.record(value, 'entities', [], ['foods', 'meals', 'goals', 'preferences']);
    if (!rec) return;
    for (const kind of ['foods', 'meals'] as const) {
      const ids = new Set<string>();
      c.list(rec[kind], kind)?.forEach((item, i) => {
        const where = at(kind, item, i);
        if (kind === 'foods') c.food(item, where);
        else c.meal(item, where);
        const id = isRecord(item) ? item.id : undefined;
        if (typeof id === 'string' && id !== '') {
          if (ids.has(id)) c.problem(where, 'is there twice');
          ids.add(id);
        }
      });
    }
    if (given(rec, 'goals')) c.goals(rec.goals, 'goals');
    if (given(rec, 'preferences')) c.preferences(rec.preferences, 'preferences');
  });
}

/** That `next` keeps each unit of `stored`, with its id (a unit stays: storage.md). */
export function checkUnitsKept(stored: Food, next: Food): string[] {
  const kept = new Set(next.units.map((u) => u.id));
  return stored.units
    .filter((u) => !kept.has(u.id))
    .map((u) => `foods[${next.id}]: unit ${u.id} is gone (a unit is deleted, never removed)`);
}

/**
 * The parent of each ingredient (in a meal or a quick button), in entities of a valid shape.
 * `missing`: the ids of the foods that `food` does not give, once each, in order (for `apply`,
 * a conflict). `problems`: each ingredient whose food does not have its `unit_id`. A deleted
 * food or unit resolves.
 */
export function checkParents(
  entities: Entities,
  food: (id: string) => Food | undefined,
): { missing: string[]; problems: string[] } {
  const missing: string[] = [];
  const problems: string[] = [];
  const check = (ing: { food_id: string; unit_id?: string }, where: string) => {
    const parent = food(ing.food_id);
    if (!parent) {
      if (!missing.includes(ing.food_id)) missing.push(ing.food_id);
    } else if (ing.unit_id !== undefined && !parent.units.some((u) => u.id === ing.unit_id)) {
      problems.push(`${where}: food ${ing.food_id} has no unit ${ing.unit_id}`);
    }
  };
  for (const meal of entities.meals ?? []) {
    meal.ingredients.forEach((ing, i) => check(ing, `meals[${meal.id}].ingredients[${i}]`));
  }
  entities.preferences?.quick_buttons.forEach((b, i) => {
    if (b.ingredient) check(b.ingredient, `preferences.quick_buttons[${i}].ingredient`);
  });
  return { missing, problems };
}
