import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { sharedFoodDraft, yamlOf } from './sharedFood';

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const read = (yaml: string) => sharedFoodDraft(parse(yaml), ids());

// As the Gemini app writes them.
const borscht = `name: борщ на говяжьем бульоне (без сметаны)
basis: per_100g
calories_kcal: 55
protein_g: 3.2
fat_g: 2.5
carbs_g: 4.8
fiber_g: 1.1
salt_g: 0.6
water_ml: 88
notes: Среднее для домашнего борща с мясом и классической зажаркой.
`;
const cake = `name: торт «Птичье молоко» (классический)
basis: per_100g
piece_size: 110g
calories_kcal: 445
protein_g: 3.5
fat_g: 24.5
carbs_g: 52.0
fiber_g: 0.8
notes: Среднее для классического рецепта; 1 стандартный кусок ≈ 110 г.
`;

describe('a shared food', () => {
  it('opens as a new food with its name and values per 100 g; notes are left out', () => {
    expect(read(borscht)).toEqual({
      ok: true,
      draft: {
        kind: 'food-draft',
        id: 'id1',
        name: 'борщ на говяжьем бульоне (без сметаны)',
        isMl: false,
        basis: '100',
        values: {
          kcal: '55',
          protein_g: '3.2',
          fat_g: '2.5',
          carbs_g: '4.8',
          fiber_g: '1.1',
          salt_g: '0.6',
          water_ml: '88',
        },
        units: [],
        barcodes: [],
      },
    });
  });

  it('gets a unit with no name from piece_size; a value not given stays empty', () => {
    const food = read(cake);
    expect(food.ok && food.draft.units).toEqual([{ id: 'id2', name: '', sizeText: '110' }]);
    expect(food.ok && food.draft.values).toMatchObject({ carbs_g: '52', water_ml: '' });
  });

  it('reads the basis: its amount and base, whatever follows', () => {
    const basis = (b: string) => {
      const food = read(`basis: ${b}\ncalories_kcal: 1`);
      return food.ok ? [food.draft.basis, food.draft.isMl] : food.problem;
    };
    expect(basis('per_100g_cooked')).toEqual(['100', false]);
    expect(basis('per_100ml')).toEqual(['100', true]);
    expect(basis('per_30g')).toEqual(['30', false]);
    expect(basis('per 100 g')).toEqual(['100', false]);
    expect(basis('per_serving')).toMatch(/^basis:/);
  });

  it('says what is wrong with one that is not a food', () => {
    const problem = (yaml: string) => {
      const food = read(yaml);
      return food.ok ? 'ok' : food.problem;
    };
    expect(problem('just some text')).toMatch(/not a food/);
    expect(problem('name: x\ncalories_kcal: 5')).toMatch(/^basis:/);
    expect(problem('name: x\nbasis: per_100g\nnotes: none')).toMatch(/^No values/);
    expect(problem('basis: per_100g\nkcal_calories: 5\npiece_size: 200ml')).toMatch(/^No values/);
    expect(problem('basis: per_100g\ncalories_kcal: 5\npiece_size: 200ml')).toMatch(
      /^piece_size: expected a size in g/,
    );
  });

  it('finds the YAML in a code block of a longer text', () => {
    const reply = 'Here it is:\n\n```yaml\nname: a\nbasis: per_100g\n```\n\nEnjoy!';
    expect(yamlOf(reply)).toBe('name: a\nbasis: per_100g\n');
    expect(yamlOf(borscht)).toBe(borscht);
  });
});
