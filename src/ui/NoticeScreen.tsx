import type { ComponentChildren } from 'preact';

/**
 * A full screen over the app, for an event that must not occur (a conflict, a failure of the
 * store): a title, a short text, buttons (docs/ui-0.3.md, Decisions). What is below it stays
 * open, so a form keeps its draft.
 */
export function NoticeScreen({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <div class="notice-screen" role="dialog" aria-modal="true" aria-label={title}>
      <div class="app notice-screen-body">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  );
}
