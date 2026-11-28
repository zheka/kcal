import { Popup } from './Popup';

/** A save found data that another window changed (docs/ui-0.3.md, Conflicts). */
export function ConflictPopup({ onMerge }: { onMerge: () => void }) {
  return (
    <Popup title="Changed in another window">
      <div class="actions">
        <button type="button" class="button primary" onClick={onMerge}>
          Merge and continue editing
        </button>
      </div>
    </Popup>
  );
}
