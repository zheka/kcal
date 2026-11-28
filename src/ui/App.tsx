import type { JSX } from 'preact';
import { dropDraft } from './drafts';
import { DayNav, DayScreen } from './DayScreen';
import { FoodScreen } from './FoodForm';
import { GoalsScreen } from './GoalsScreen';
import { LibraryScreen } from './LibraryScreen';
import { CloseIcon, MenuIcon } from './icons';
import { MenuScreen } from './MenuScreen';
import { ProblemScreen } from './ProblemScreen';
import { ReadFailed } from './ReadFailed';
import { SettingsScreen } from './SettingsScreen';
import { goBack, navigate, paths, route, today, type Screen } from './router';
import { fatal, isAppFailure } from './shell';
import { useSnapshot, useStore } from './snapshot';

interface View {
  title: string;
  body: JSX.Element;
  /** The day screens: the menu button in place of Close. */
  root?: boolean;
  /** In place of the title (the day screens: ‹ date ›). */
  header?: JSX.Element;
}

function dayView(date: string): View {
  return {
    title: date,
    header: <DayNav date={date} />,
    body: <DayScreen date={date} />,
    root: true,
  };
}

function viewOf(screen: Screen, path: string): View {
  switch (screen.kind) {
    case 'today':
      return dayView(today.value);
    case 'day':
      return dayView(screen.date);
    case 'new-meal':
      return { title: 'New meal', body: <NotPorted /> };
    case 'meal':
      return { title: 'Meal', body: <NotPorted /> };
    case 'meal-again':
      return { title: 'Eat again', body: <NotPorted /> };
    case 'library':
      return { title: 'Library', body: <LibraryScreen /> };
    case 'new-food':
      return { title: 'New food', body: <FoodScreen path={path} /> };
    case 'food':
      return { title: 'Food', body: <FoodScreen path={path} id={screen.id} /> };
    case 'goals':
      return { title: 'Goals', body: <GoalsScreen path={path} /> };
    case 'settings':
      return { title: 'Settings', body: <SettingsScreen /> };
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
  if (failure && !isAppFailure(failure)) return <ReadFailed failure={failure} reload={reload} />;
  return <p class="empty">Not ported yet.</p>;
}

/** The shell: the screen of the route, or the full screen of a failure for the app. */
export function App() {
  const store = useStore();
  const failure = fatal.value;
  if (failure) return <ProblemScreen failure={failure} store={store} />;

  const { path, screen } = route.value;
  const { title, body, root, header } = viewOf(screen, path);
  return (
    <div class="app">
      <header class="topbar">
        {header ?? <h1>{title}</h1>}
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
