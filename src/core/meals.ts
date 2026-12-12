import { mealsOn } from './nutrition';
import { atLocalMinute, localDate, localMinute, localMinuteOf, toTime } from './time';
import type { Meal, Time } from './types';

/**
 * When a new meal on `date` is consumed, by default, as a local minute: now when `date` is
 * today; otherwise one minute after that day's last meal, or 12:00 on a day without meals.
 */
export function defaultMealMinute(meals: readonly Meal[], date: string, now: Date): string {
  if (date === localDate(now)) return localMinute(now);
  const last = mealsOn(meals, date).at(-1);
  if (!last) return `${date}T12:00`;
  const [h, m] = localMinuteOf(last.consumed_at).slice(11).split(':').map(Number) as [
    number,
    number,
  ];
  const minutes = Math.min(h * 60 + m + 1, 23 * 60 + 59);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date}T${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/**
 * The stored time of a meal set to a local minute. An edited meal whose minute is the same
 * keeps its time, offset too. Otherwise the time is in the device's zone: an edited meal keeps
 * its seconds and milliseconds; a new one takes them from now, so meals of the same minute keep
 * the order they were logged in. A new meal at the current minute gets the exact moment.
 */
export function consumedAtFor(local: string, existing: Meal | undefined, now: Date): Time {
  if (existing && localMinuteOf(existing.consumed_at) === local) return existing.consumed_at;
  return atLocalMinute(local, existing ? existing.consumed_at : toTime(now));
}
