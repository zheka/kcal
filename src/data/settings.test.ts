import 'fake-indexeddb/auto';
import { IDBFactory, forceCloseDatabase } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from '../core/testData';
import { createSettings } from './settings';
import { createStore } from './store';

let factory: IDBFactory;
let connections: IDBDatabase[];

/** A factory that keeps the connections that it opens, and fails `failures` opens first. */
function spied(failures = 0): IDBFactory {
  return {
    open: (name: string, version?: number) => {
      if (failures-- > 0) throw new DOMException('blocked', 'SecurityError');
      const request = factory.open(name, version);
      request.addEventListener('success', () => connections.push(request.result));
      return request;
    },
    deleteDatabase: (name: string) => factory.deleteDatabase(name),
    cmp: (a: unknown, b: unknown) => factory.cmp(a, b),
    databases: () => factory.databases(),
  } as IDBFactory;
}

beforeEach(() => {
  factory = new IDBFactory();
  connections = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('settings', () => {
  it('keeps a value by name, across windows; "" removes it', async () => {
    const a = createSettings({ factory: spied() });
    expect(await a.get('gemini')).toEqual({ ok: true, value: undefined });
    expect(await a.set('gemini', 'k1')).toEqual({ ok: true, value: undefined });
    const b = createSettings({ factory: spied() });
    expect(await b.get('gemini')).toEqual({ ok: true, value: 'k1' });
    await b.set('gemini', '');
    expect(await a.get('gemini')).toEqual({ ok: true, value: undefined });
  });

  it('is a separate database: import and reset of kcal do not touch it', async () => {
    const settings = createSettings({ factory: spied() });
    await settings.set('gemini', 'k1');
    const store = createStore({ factory: spied() });
    await store.importAll(snapshot());
    await store.reset();
    expect(await settings.get('gemini')).toEqual({ ok: true, value: 'k1' });
    const out = await store.exportAll();
    expect(JSON.stringify(out)).not.toContain('k1');
  });

  it('gives unavailable when it does not open, for that call only', async () => {
    const settings = createSettings({ factory: spied(1) });
    expect(await settings.get('gemini')).toEqual({
      ok: false,
      reason: 'unavailable',
      message: 'blocked',
    });
    expect(await settings.get('gemini')).toEqual({ ok: true, value: undefined });
  });

  it('opens again after the browser closes the connection', async () => {
    const settings = createSettings({ factory: spied() });
    await settings.set('gemini', 'k1');
    forceCloseDatabase(connections[0] as never); // its types want fake-indexeddb's class
    expect(await settings.get('gemini')).toEqual({ ok: true, value: 'k1' });
    expect(connections).toHaveLength(2);
  });

  it('gives storage when a write fails, for that call only', async () => {
    const settings = createSettings({ factory: spied() });
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('The disk is full', 'QuotaExceededError');
    });
    expect(await settings.set('gemini', 'k1')).toEqual({
      ok: false,
      reason: 'storage',
      message: 'The disk is full',
    });
    expect(await settings.get('gemini')).toEqual({ ok: true, value: undefined });
    expect(await settings.set('gemini', 'k1')).toEqual({ ok: true, value: undefined });
  });

  it('gives unexpected for a value that is not a string', async () => {
    const settings = createSettings({ factory: spied() });
    await settings.get('x');
    await new Promise<void>((resolve) => {
      const tx = connections[0]!.transaction('settings', 'readwrite');
      tx.objectStore('settings').put(42, 'x');
      tx.oncomplete = () => resolve();
    });
    expect(await settings.get('x')).toEqual({
      ok: false,
      reason: 'unexpected',
      message: 'setting x is not a string',
    });
  });
});
