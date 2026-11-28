import { useEffect, useState } from 'preact/hooks';
import { loadDraft, keepDraft } from './drafts';

/**
 * The draft of a form, kept in memory under `key` (the form's path) while the user leaves the
 * form for another screen, until Save or Close drops it (docs/ui-0.3.md, A form). `start` makes
 * it when there is none.
 */
export function useFormDraft<D>(
  key: string,
  start: () => D,
): [D, (update: D | ((draft: D) => D)) => void] {
  const [draft, setDraft] = useState<D>(() => loadDraft<D>(key) ?? start());
  useEffect(() => keepDraft(key, draft), [key, draft]);
  return [draft, setDraft];
}
