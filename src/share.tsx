import { render } from 'preact';
import { sharedFoodDraft, yamlOf } from './core/sharedFood';
import { takeShares, type Share } from './data/inbox';
import { keepDraft } from './ui/drafts';
import { Popup } from './ui/Popup';
import { navigate, paths } from './ui/router';

/**
 * All of the app's code for shares from other apps (docs/share-target.md). The service worker
 * keeps a share in the inbox and starts the app; here the app takes it. A food as YAML opens the
 * new food form with it, unsaved; anything else gets a popup that says why it can't be used.
 */
export async function receiveShares(newId: () => string): Promise<void> {
  const taken = await takeShares();
  if (!taken.ok) {
    showProblem('Could not read what was shared', taken.message);
    return;
  }
  // The newest share is the one just made; any older one was left by a failed start.
  const share = taken.value.at(-1);
  if (share) await openShare(share, newId);
}

/** The shared text: the text field, else a file's text (a .yaml from Files), else the title. */
async function textOf(share: Share): Promise<string> {
  if (share.text.trim()) return share.text;
  const file = share.files[0];
  if (file) return file.text();
  return share.title;
}

export async function openShare(share: Share, newId: () => string): Promise<void> {
  const text = await textOf(share);
  let data: unknown;
  try {
    const { parse } = await import('yaml');
    data = parse(yamlOf(text));
  } catch (e) {
    showProblem('This is not YAML', e instanceof Error ? e.message : String(e), text);
    return;
  }
  const food = sharedFoodDraft(data, newId);
  if (!food.ok) {
    showProblem('This is not a food', food.problem, text);
    return;
  }
  keepDraft(paths.newFood(), food.draft);
  navigate(paths.newFood());
}

/** A popup over the app, an element of its own: the app's screens know nothing of it. */
function showProblem(title: string, problem: string, text?: string): void {
  const host = document.createElement('div');
  document.body.append(host);
  const close = () => {
    render(null, host);
    host.remove();
  };
  render(
    <Popup title={title}>
      <p class="share-problem">{problem}</p>
      {text !== undefined && <pre class="share-text">{text || '(nothing)'}</pre>}
      <button type="button" class="button primary" onClick={close}>
        OK
      </button>
    </Popup>,
    host,
  );
}
