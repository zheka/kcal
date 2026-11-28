import type { ComponentChildren } from 'preact';

/** A small window above the screen, with a title, until the user chooses one of its buttons. */
export function Popup({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <div class="popup-backdrop">
      <div class="popup" role="dialog" aria-modal="true" aria-label={title}>
        <h2 class="popup-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
