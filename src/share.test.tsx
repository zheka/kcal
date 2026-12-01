import { cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { snapshot } from './core/testData';
import type { Share } from './data/inbox';
import { openShare } from './share';
import { clearDrafts } from './ui/drafts';
import { route } from './ui/router';
import { startApp, storedData } from './ui/testApp';

const shared = (text: string, files: File[] = []): Share => ({
  at: 1,
  title: '',
  text,
  url: '',
  files,
});
const cake = `**Торт «Птичье молоко»**, estimated, per 100 g.

\`\`\`json
{"name_ru":"торт «птичье молоко»","source":"estimate","basis_amount":100,"basis_unit":"g","protein_g":3.5,"fat_g":24.5,"carbs_g":52,"units":[{"size":110}],"notes":"typical recipe"}
\`\`\`
`;
const bread = `{"name":"Bread","generic_name_ru":"хлеб","barcode":"4006040007017","source":"label","basis_amount":100,"basis_unit":"g","calories_kcal":240,"carbs_g":48,"fiber_g":3}`;
const lunch = `**котлета с гречкой** …

\`\`\`json
{"foods":[{"dish_ru":"котлета с гречкой","name_ru":"котлета жареная","basis_unit":"g","units":[{"name_en":"piece","size":90}],"amount":1,"amount_unit":"piece","source":"estimate","basis_amount":100,"fat_g":18,"carbs_g":8,"fiber_g":0.5,"protein_g":15,"salt_g":1.2},{"name":"Bread","barcode":"4006040007017","basis_unit":"g","amount":40,"amount_unit":"g","source":"label","basis_amount":100,"calories_kcal":240,"carbs_g":48,"fiber_g":3},{"name_ru":"пиво светлое","basis_unit":"ml","amount":500,"amount_unit":"ml","source":"estimate","basis_amount":100,"carbs_g":3.6,"protein_g":0.5,"alcohol_vol":5}]}
\`\`\`
`;
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  clearDrafts();
});

describe('a share', () => {
  it('of a new food opens the new food form with it; Save stores it', async () => {
    const store = await startApp(snapshot());
    await openShare(shared(cake), store);
    expect(route.value.path).toBe('/new-food');
    await waitFor(() => expect(input('Name').value).toBe('торт «птичье молоко»'));
    expect(input('kcal').value).toBe('442.5');
    expect(input('Protein (g)').value).toBe('3.5');
    expect(input('Size of 1 unit').value).toBe('110');
    click('Save');
    await waitFor(async () =>
      expect((await storedData(store)).foods).toContainEqual(
        expect.objectContaining({
          name: 'торт «птичье молоко»',
          label: {
            is_base_in_ml: false,
            per_100: { kcal: 442.5, protein_g: 3.5, fat_g: 24.5, carbs_g: 52 },
          },
          units: [expect.objectContaining({ name: '', amount_in_base: 110 })],
        }),
      ),
    );
  });

  it('of a .json file reads the file', async () => {
    const store = await startApp(snapshot());
    await openShare(shared('', [new File([cake], 'cake.json')]), store);
    await waitFor(() => expect(input('Name').value).toBe('торт «птичье молоко»'));
  });

  it('of a food in the library asks; the food opens with the shared values and keeps its name', async () => {
    const store = await startApp(snapshot());
    await openShare(shared(bread), store);
    expect(screen.getByRole('dialog', { name: 'Already in the library?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^bread/ }));
    expect(route.value.path).toBe('/food/f%3Abread');
    await waitFor(() => expect(input('Name').value).toBe('bread'));
    expect(input('kcal').value).toBe('240');
  });

  it('of a food in the library can still make a new food', async () => {
    const store = await startApp(snapshot());
    await openShare(shared(bread), store);
    click('New food');
    expect(route.value.path).toBe('/new-food');
    await waitFor(() => expect(input('Name').value).toBe('хлеб Bread'));
  });

  it('of a meal opens a new meal now with its foods, names those left out; Save stores all', async () => {
    const store = await startApp(snapshot());
    await openShare(shared(lunch), store);
    expect(route.value.path).toBe('/new-meal');
    expect(screen.getByRole('dialog', { name: 'Some foods left out' }).textContent).toContain(
      'пиво светлое',
    );
    click('OK');
    await waitFor(() => expect(input('Amount of котлета жареная').value).toBe('1'));
    expect(input('Amount of bread').value).toBe('40');
    click('Save (+2)');
    await waitFor(() => expect(route.value.path).toBe('/'));
    const data = await storedData(store);
    expect(data.meals).toHaveLength(snapshot().meals.length + 1);
    expect(data.foods.find((f) => f.name === 'котлета жареная')).toBeTruthy();
    expect(data.foods.find((f) => f.id === 'f:bread')!.label.per_100.kcal).toBe(240);
  });

  it('of a meal with no food it can use fails', async () => {
    const store = await startApp(snapshot());
    await openShare(shared('{"foods":[{"name_ru":"суп"}]}'), store);
    expect(route.value.path).toBe('/');
    expect(screen.getByRole('dialog', { name: 'Sharing failed' })).toBeTruthy();
  });

  it('of something else stays on today, with a popup that says sharing failed', async () => {
    const store = await startApp(snapshot());
    await openShare(shared('https://example.com/a-recipe'), store);
    expect(route.value.path).toBe('/');
    expect(screen.getByRole('dialog', { name: 'Sharing failed' })).toBeTruthy();
    click('OK');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
