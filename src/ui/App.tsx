import type { JSX } from 'preact';
import type { Failure } from '../data/store';
import { dropDraft } from './drafts';
import { CloseIcon, MenuIcon } from './icons';
import { MenuScreen } from './MenuScreen';
import { ProblemScreen } from './ProblemScreen';
import { goBack, navigate, paths, route, today, type Screen } from './router';
import { fatal, isAppFailure } from './shell';
import { useSnapshot, useStore } from './snapshot';

interface View {
  title: string;
  body: JSX.Element;
  /** The day screens: the menu button in place of Close. */
  root?: boolean;
}

function viewOf(screen: Screen): View {
  switch (screen.kind) {
    case 'today':
      return { title: today.value, body: <NotPorted />, root: true };
    case 'day':
      return { title: screen.date, body: <NotPorted />, root: true };
    case 'new-meal':
      return { title: 'New meal', body: <NotPorted /> };
    case 'meal':
      return { title: 'Meal', body: <NotPorted /> };
    case 'meal-again':
      return { title: 'Eat again', body: <NotPorted /> };
    case 'library':
      return { title: 'Library', body: <NotPorted /> };
    case 'new-food':
      return { title: 'New food', body: <NotPorted /> };
    case 'food':
      return { title: 'Food', body: <NotPorted /> };
    case 'goals':
      return { title: 'Goals', body: <NotPorted /> };
    case 'settings':
      return { title: 'Settings', body: <NotPorted /> };
    case 'menu':
      return { title: 'Menu', body: <MenuScreen /> };
    case 'not-found':
      return { title: 'Not found', body: <p class="empty">Nothing here.</p> };
  }
}

const NO_MEALS = { ids: [] };

/**
 * A screen of 0.2 that is not on the 0.3 store yet (docs/ui-0.3.md, Order of work). It reads
 * as a screen does, so the failures show as they will.
 */
function NotPorted() {
  const { failure, reload } = useSnapshot(NO_MEALS);
  if (failure && !isAppFailure(failure)) {
    return (
      <div class="actions column">
        <p class="error">Could not read the data: {messageOf(failure)}</p>
        <button type="button" class="button" onClick={reload}>
          Try again
        </button>
      </div>
    );
  }
  return <p class="empty">Not ported yet.</p>;
}

function messageOf(failure: Failure): string {
  switch (failure.reason) {
    case 'invalid':
      return failure.problems.join('; ');
    case 'storage':
    case 'unavailable':
    case 'unexpected':
      return failure.message;
    default:
      return failure.reason;
  }
}

/** The shell: the screen of the route, or the full screen of a failure for the app. */
export function App() {
  const store = useStore();
  const failure = fatal.value;
  if (failure) return <ProblemScreen failure={failure} store={store} />;

  const { path, screen } = route.value;
  const { title, body, root } = viewOf(screen);
  return (
    <div class="app">
      <header class="topbar">
        <h1>{title}</h1>
        {root ? (
          <button
            type="button"
            class="icon-button push-right"
            aria-label="Menu"
            onClick={() => navigate(paths.menu())}
          >
            <MenuIcon />
          </button>
        ) : (
          <button
            type="button"
            class="icon-button push-right"
            aria-label="Close"
            onClick={() => {
              // Closing drops the screen's unsaved draft.
              dropDraft(path);
              goBack(paths.today());
            }}
          >
            <CloseIcon />
          </button>
        )}
      </header>
      {/* A new route is a new screen: forms start from their own state. */}
      <main key={path}>{body}</main>
    </div>
  );
}
