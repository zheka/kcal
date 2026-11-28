import { useEffect, useState } from 'preact/hooks';
import { loadDraft, keepDraft } from './drafts';

/**
 * The draft of a form, kept in memory under `key` (the form's path) while the user leaves the
 * form for another screen, until Save or Close drops it (docs/ui-0.3.md, A form). `start` makes
 * it when the kept draft is not the form's own (`isOwn`): none, or how the form starts (a
 * `FoodStart`), which `start` gets.
 */
export function useFormDraft<D>(
  key: string,
  start: (kept: unknown) => D,
  isOwn: (kept: unknown) => boolean = (kept) => kept !== undefined,
): [D, (update: D | ((draft: D) => D)) => void] {
  const [draft, setDraft] = useState<D>(() => {
    const kept = loadDraft<unknown>(key);
    return isOwn(kept) ? (kept as D) : start(kept);
  });
  useEffect(() => keepDraft(key, draft), [key, draft]);
  return [draft, setDraft];
}
