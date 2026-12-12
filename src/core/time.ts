/**
 * Stored times are ISO 8601 strings with milliseconds and an offset,
 * `YYYY-MM-DDTHH:mm:ss.sss±HH:MM` (docs/storage.md, The data): the local date and time where
 * they happened. Their local date and minute are read from the string. Forms and screens work
 * with local dates (`YYYY-MM-DD`) and local minutes (`YYYY-MM-DDTHH:mm`); a new time takes the
 * device's current time zone.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date of `d`: `YYYY-MM-DD`. */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local date and time of `d` to the minute: `YYYY-MM-DDTHH:mm`, as a datetime-local input. */
export function localMinute(d: Date): string {
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A real calendar date written as `YYYY-MM-DD`. */
export function isValidDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d); // Date.UTC would read years 0 to 99 as 1900 to 1999
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** A real local date and time written as `YYYY-MM-DDTHH:mm`. */
export function isValidLocalMinute(text: string): boolean {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(text);
  return !!m && isValidDate(m[1]!) && Number(m[2]) < 24 && Number(m[3]) < 60;
}

/** The date `days` after `date` (negative: before). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return localDate(new Date(y, m - 1, d + days));
}

/** The offset limits of a time, in minutes: `-12:00` to `+14:00`. */
const MIN_OFFSET = -12 * 60;
const MAX_OFFSET = 14 * 60;

const TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})\.\d{3}([+-])(\d{2}):(\d{2})$/;

/**
 * A stored time: `YYYY-MM-DDTHH:mm:ss.sss±HH:MM`, a real date and time, an offset from
 * `-12:00` to `+14:00`; UTC is `+00:00` (never `Z` or `-00:00`).
 */
export function isValidTime(text: unknown): text is string {
  if (typeof text !== 'string') return false;
  const m = TIME.exec(text);
  if (!m || !isValidDate(m[1]!)) return false;
  if (Number(m[2]) > 23 || Number(m[3]) > 59 || Number(m[4]) > 59) return false;
  const offsetMinutes = Number(m[6]) * 60 + Number(m[7]);
  if (Number(m[7]) > 59) return false;
  if (m[5] === '-' && offsetMinutes === 0) return false;
  const offset = m[5] === '-' ? -offsetMinutes : offsetMinutes;
  return offset >= MIN_OFFSET && offset <= MAX_OFFSET;
}

/**
 * The stored time of the moment `d`, in the device's time zone at that moment. The offset is
 * whole minutes, and the local fields follow from it, so the string is exactly `d`'s moment.
 */
export function toTime(d: Date): string {
  const offset = -Math.round(d.getTimezoneOffset());
  const local = new Date(d.getTime() + offset * 60_000);
  const abs = Math.abs(offset);
  return (
    `${String(local.getUTCFullYear()).padStart(4, '0')}-${pad(local.getUTCMonth() + 1)}-` +
    `${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:` +
    `${pad(local.getUTCSeconds())}.${String(local.getUTCMilliseconds()).padStart(3, '0')}` +
    `${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** The local date of a stored time: its first 10 characters. */
export function localDateOf(time: string): string {
  return time.slice(0, 10);
}

/** The local minute of a stored time, for a datetime-local input. */
export function localMinuteOf(time: string): string {
  return time.slice(0, 16);
}

/** The seconds and milliseconds of a stored time: `:ss.sss`. */
const subMinuteOf = (time: string) => time.slice(16, 23);

/**
 * The stored time of a local minute (`YYYY-MM-DDTHH:mm`), in the device's time zone then, with
 * its seconds and milliseconds taken from `subMinute`: editing a time changes only its minute,
 * so the hidden seconds keep entries of the same minute in the order they were logged. A
 * minute that a clock change skips moves on by the change.
 */
export function atLocalMinute(local: string, subMinute: string): string {
  if (!isValidLocalMinute(local)) throw new Error(`not a local minute: ${local}`);
  const [date = '', time = ''] = local.split('T');
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  const [s, ms] = subMinuteOf(subMinute).slice(1).split('.').map(Number) as [number, number];
  return toTime(new Date(y, mo - 1, d, h, mi, s, ms));
}
