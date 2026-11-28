import { NoticeScreen } from './NoticeScreen';

/** A save found data that another window changed (docs/ui-0.3.md, Conflicts). */
export function ConflictScreen({ onMerge }: { onMerge: () => void }) {
  return (
    <NoticeScreen title="Changed in another window">
      <p>
        Another window saved changes to this data. Merge them with yours, check the result, and save
        again.
      </p>
      <div class="actions column">
        <button type="button" class="button primary" onClick={onMerge}>
          Merge and continue editing
        </button>
      </div>
    </NoticeScreen>
  );
}
