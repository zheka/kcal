import { signal } from '@preact/signals';
import { isValidDate, localDate } from '../core/time';

/**
 * Hash routes (`#/library`, `#/food/<id>`), so the phone's back button and reloads work with
 * static hosting (docs/ui-0.3.md, Routes). The URL names a screen of a resource, without
 * parameters: how a form starts is its draft. The router knows nothing about ids: an id is one
 * encoded path segment, and no fixed word is where an id can be.
 */
export type Screen =
  | { kind: 'today' }
  | { kind: 'day'; date: string }
  | { kind: 'new-meal'; date?: string }
  | { kind: 'meal'; id: string }
  | { kind: 'meal-again'; id: string }
  | { kind: 'library' }
  | { kind: 'new-food' }
  | { kind: 'food'; id: string }
  | { kind: 'goals' }
  | { kind: 'settings' }
  | { kind: 'menu' }
  | { kind: 'not-found' };

export interface Route {
  /** The path as in the URL: the key of the screen's draft. */
  path: string;
  screen: Screen;
}

const seg = encodeURIComponent;

/** The path of each screen. */
export const paths = {
  today: () => '/',
  day: (date: string) => `/day/${seg(date)}`,
  newMeal: (date?: string) => (date === undefined ? '/new-meal' : `/new-meal/${seg(date)}`),
  meal: (id: string) => `/meal/${seg(id)}`,
  mealAgain: (id: string) => `/meal/${seg(id)}/again`,
  library: () => '/library',
  newFood: () => '/new-food',
  food: (id: string) => `/food/${seg(id)}`,
  goals: () => '/goals',
  settings: () => '/settings',
  menu: () => '/menu',
};

const notFound: Screen = { kind: 'not-found' };

/** The screen of a path. A path that is not a route, or has a bad segment or date: not-found. */
export function parseRoute(path: string): Screen {
  if (path === '/') return { kind: 'today' };
  if (!path.startsWith('/')) return notFound;
  const segments: string[] = [];
  for (const raw of path.slice(1).split('/')) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return notFound;
    }
    if (decoded === '') return notFound;
    segments.push(decoded);
  }
  const [first, second, third, ...rest] = segments;
  if (rest.length > 0) return notFound;
  if (second === undefined) {
    switch (first) {
      case 'new-meal':
        return { kind: 'new-meal' };
      case 'library':
        return { kind: 'library' };
      case 'new-food':
        return { kind: 'new-food' };
      case 'goals':
        return { kind: 'goals' };
      case 'settings':
        return { kind: 'settings' };
      case 'menu':
        return { kind: 'menu' };
      default:
        return notFound;
    }
  }
  if (third === undefined) {
    switch (first) {
      case 'day':
        return isValidDate(second) ? { kind: 'day', date: second } : notFound;
      case 'new-meal':
        return isValidDate(second) ? { kind: 'new-meal', date: second } : notFound;
      case 'meal':
        return { kind: 'meal', id: second };
      case 'food':
        return { kind: 'food', id: second };
      default:
        return notFound;
    }
  }
  return first === 'meal' && third === 'again' ? { kind: 'meal-again', id: second } : notFound;
}

function current(): Route {
  const path = location.hash.replace(/^#/, '') || '/';
  return { path, screen: parseRoute(path) };
}

export const route = signal<Route>(current());

const update = () => (route.value = current());
window.addEventListener('popstate', update);
window.addEventListener('hashchange', update);

/** Opens a screen; the back button returns from it. */
export function navigate(path: string): void {
  history.pushState({ kcal: true }, '', `#${path}`);
  update();
}

/**
 * Leaves the current screen: back to where it was opened from, or to `fallback` when it was
 * opened directly (from a link or a reload).
 */
export function goBack(fallback = '/'): void {
  if ((history.state as { kcal?: boolean } | null)?.kcal) {
    history.back();
  } else {
    history.replaceState(null, '', `#${fallback}`);
    update();
  }
}

/**
 * Leaves the current screen for `path` (a saved meal: its day): back, as `goBack`, and the
 * screen it lands on is `path`, in place of where it was opened from if that is another one.
 */
export function goBackTo(path: string): void {
  if ((history.state as { kcal?: boolean } | null)?.kcal) {
    window.addEventListener(
      'popstate',
      () => {
        if (current().path !== path) replaceRoute(path);
      },
      { once: true },
    );
    history.back();
  } else {
    history.replaceState(null, '', `#${path}`);
    update();
  }
}

/** Shows another screen in place of this one: back skips it (moving between days). */
export function replaceRoute(path: string): void {
  history.replaceState(history.state, '', `#${path}`);
  update();
}

/** Today's local date as a signal, refreshed when the app comes back to the foreground. */
export const today = signal(localDateNow());

function localDateNow(): string {
  return localDate(new Date());
}

const refreshToday = () => (today.value = localDateNow());
document.addEventListener('visibilitychange', refreshToday);
window.addEventListener('focus', refreshToday);
