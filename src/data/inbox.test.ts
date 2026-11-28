// IndexedDB (jsdom has none) from fake-indexeddb.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { addShare, takeShares, type Share } from './inbox';

const share = (text: string, at: number): Share => ({ at, title: '', text, url: '', files: [] });

describe('the share inbox', () => {
  it('gives all the shares to one take, oldest first, and nothing to the next', async () => {
    await addShare(share('first', 1));
    await addShare(share('second', 2));
    expect(await takeShares()).toEqual({
      ok: true,
      value: [share('first', 1), share('second', 2)],
    });
    expect(await takeShares()).toEqual({ ok: true, value: [] });
  });
});
