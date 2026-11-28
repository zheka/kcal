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
const cake = `name: торт «Птичье молоко»
basis: per_100g
piece_size: 110g
calories_kcal: 445
protein_g: 3.5
notes: 1 стандартный кусок ≈ 110 г.
`;
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  clearDrafts();
});

describe('a share', () => {
  it('of a food opens the new food form with it; Save stores it', async () => {
    const store = await startApp(snapshot());
    await openShare(shared(cake), store.newId);
    expect(route.value.path).toBe('/new-food');
    await waitFor(() => expect(input('Name').value).toBe('торт «Птичье молоко»'));
    expect(input('kcal').value).toBe('445');
    expect(input('Protein (g)').value).toBe('3.5');
    expect(input('Size of 1 unit').value).toBe('110');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect((await storedData(store)).foods).toContainEqual(
        expect.objectContaining({
          name: 'торт «Птичье молоко»',
          label: { is_base_in_ml: false, per_100: { kcal: 445, protein_g: 3.5 } },
          units: [expect.objectContaining({ name: '', amount_in_base: 110 })],
        }),
      ),
    );
  });

  it('of a .yaml file reads the file', async () => {
    const store = await startApp(snapshot());
    await openShare(shared('', [new File([cake], 'cake.yaml')]), store.newId);
    await waitFor(() => expect(input('Name').value).toBe('торт «Птичье молоко»'));
  });

  it('of something else stays on today, with a popup that says why and shows the text', async () => {
    const store = await startApp(snapshot());
    await openShare(shared('https://example.com/a-recipe'), store.newId);
    expect(route.value.path).toBe('/');
    expect(screen.getByRole('dialog', { name: 'This is not a food' })).toBeTruthy();
    expect(screen.getByText('https://example.com/a-recipe')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
