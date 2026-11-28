import { signal } from '@preact/signals';
import { createSettings, type Settings } from '../data/settings.ts';
import type { Failure } from '../data/store.ts';

/**
 * The user's API keys, by name: device settings (`kcal-settings`, docs/storage.md), never in
 * the stored data or a backup, shown here as a signal so what needs a key appears once it's
 * set. A key's name is its provider's (`gemini`), and `<provider>-2` for a second one.
 */
export const KEY_NAMES = ['gemini', 'gemini-2'] as const;
export type KeyName = (typeof KEY_NAMES)[number];

/** Each key, '' when there is none; undefined until they have been read. */
export const keys = signal<Record<KeyName, string> | undefined>(undefined);

/** Why the keys could not be read: shown only where the keys are (docs/ui-0.3.md, Failures). */
export const keysFailure = signal<string | undefined>(undefined);

let settings: Settings | undefined;
const deviceSettings = () => (settings ??= createSettings());
let loading: Promise<void> | undefined;

/** A failure of the settings: always one with a message. */
const messageOf = (failure: Failure) => ('message' in failure ? failure.message : failure.reason);

const none = (): Record<KeyName, string> =>
  Object.fromEntries(KEY_NAMES.map((n) => [n, ''])) as Record<KeyName, string>;

/** Reads the keys, once. Settings that can't be read read as no keys, and say why. */
export function loadKeys(): Promise<void> {
  return (loading ??= (async () => {
    const read = none();
    for (const name of KEY_NAMES) {
      const result = await deviceSettings().get(name);
      if (!result.ok) {
        keysFailure.value = messageOf(result);
        loading = undefined; // the next screen with the keys tries again
        keys.value = none();
        return;
      }
      read[name] = result.value ?? '';
    }
    keysFailure.value = undefined;
    keys.value = read;
  })());
}

/**
 * A key as stored now, read afresh (a request reads it just before sending, so a key set or
 * forgotten meanwhile, in another tab or the app, is the one used); '' when there is none or it
 * can't be read.
 */
export async function readKey(name: KeyName): Promise<string> {
  const result = await deviceSettings().get(name);
  if (!result.ok) {
    console.error(`kcal: could not read the key ${name}: ${messageOf(result)}`);
    return '';
  }
  return result.value ?? '';
}

/** Keeps a key (trimmed); an empty one forgets it. Throws when it can't be kept. */
export async function setKey(name: KeyName, value: string): Promise<void> {
  const key = value.trim();
  const result = await deviceSettings().set(name, key);
  if (!result.ok) throw new Error(messageOf(result));
  keys.value = { ...(keys.value ?? none()), [name]: key };
}

/** Forgets what was read (tests). */
export function resetKeys(): void {
  settings = undefined;
  loading = undefined;
  keys.value = undefined;
  keysFailure.value = undefined;
}

/** The Gemini keys as stored now, for the tab's Gemini (src/ai/browser.ts). */
export async function geminiKeys(): Promise<{ key: string; key2: string }> {
  const [key, key2] = await Promise.all([readKey('gemini'), readKey('gemini-2')]);
  return { key, key2 };
}
