import { describe, expect, it } from 'vitest';
import { parseRoute, paths } from './router';

describe('parseRoute', () => {
  it('gives the screen of each route', () => {
    expect(parseRoute('/')).toEqual({ kind: 'today' });
    expect(parseRoute('/day/2026-11-28')).toEqual({ kind: 'day', date: '2026-11-28' });
    expect(parseRoute('/new-meal')).toEqual({ kind: 'new-meal' });
    expect(parseRoute('/new-meal/2026-11-28')).toEqual({ kind: 'new-meal', date: '2026-11-28' });
    expect(parseRoute('/meal/m1')).toEqual({ kind: 'meal', id: 'm1' });
    expect(parseRoute('/meal/m1/again')).toEqual({ kind: 'meal-again', id: 'm1' });
    expect(parseRoute('/library')).toEqual({ kind: 'library' });
    expect(parseRoute('/new-food')).toEqual({ kind: 'new-food' });
    expect(parseRoute('/food/f1')).toEqual({ kind: 'food', id: 'f1' });
    expect(parseRoute('/goals')).toEqual({ kind: 'goals' });
    expect(parseRoute('/settings')).toEqual({ kind: 'settings' });
    expect(parseRoute('/menu')).toEqual({ kind: 'menu' });
  });

  it('gives not-found for a path that is not a route', () => {
    for (const path of [
      '',
      'library',
      '/nothing',
      '/library/',
      '/library/x',
      '//',
      '/meal',
      '/meal/',
      '/meal//again',
      '/meal/m1/other',
      '/meal/m1/again/x',
      '/food/f1/again',
      '/library?x=1',
    ]) {
      expect(parseRoute(path), path).toEqual({ kind: 'not-found' });
    }
  });

  it('gives not-found for a bad date', () => {
    for (const date of ['2026-02-30', '2026-1-1', 'today', '2026-11-28x']) {
      expect(parseRoute(`/day/${date}`), date).toEqual({ kind: 'not-found' });
      expect(parseRoute(`/new-meal/${date}`), date).toEqual({ kind: 'not-found' });
    }
  });

  it('gives not-found for a segment that does not decode', () => {
    expect(parseRoute('/meal/%E0%A4%A')).toEqual({ kind: 'not-found' });
  });

  it('takes any id, also a fixed word or one with a slash', () => {
    expect(parseRoute('/meal/again')).toEqual({ kind: 'meal', id: 'again' });
    expect(parseRoute('/food/new')).toEqual({ kind: 'food', id: 'new' });
    expect(parseRoute('/food/a%2Fb')).toEqual({ kind: 'food', id: 'a/b' });
  });
});

describe('paths', () => {
  it('encodes ids, and parseRoute gives them back', () => {
    for (const id of ['f1', 'a/b', 'a b?#%', 'again', 'новый']) {
      expect(parseRoute(paths.food(id))).toEqual({ kind: 'food', id });
      expect(parseRoute(paths.meal(id))).toEqual({ kind: 'meal', id });
      expect(parseRoute(paths.mealAgain(id))).toEqual({ kind: 'meal-again', id });
    }
    expect(paths.food('a/b')).toBe('/food/a%2Fb');
  });

  it('gives the path of each screen', () => {
    expect(paths.today()).toBe('/');
    expect(paths.day('2026-11-28')).toBe('/day/2026-11-28');
    expect(paths.newMeal()).toBe('/new-meal');
    expect(paths.newMeal('2026-11-28')).toBe('/new-meal/2026-11-28');
    expect(paths.mealAgain('m1')).toBe('/meal/m1/again');
    expect(paths.library()).toBe('/library');
    expect(paths.newFood()).toBe('/new-food');
    expect(paths.goals()).toBe('/goals');
    expect(paths.settings()).toBe('/settings');
    expect(paths.menu()).toBe('/menu');
  });
});
