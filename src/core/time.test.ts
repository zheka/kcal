import { describe, expect, it } from 'vitest';
import {
  addDays,
  atLocalMinute,
  isValidDate,
  isValidLocalMinute,
  isValidTime,
  localDate,
  localDateOf,
  localMinute,
  localMinuteOf,
  toTime,
} from './time';

// Tests run in Europe/Berlin (see vite.config.ts): UTC+1 in winter, UTC+2 in summer.

describe('local dates and minutes', () => {
  it('formats local date and minute', () => {
    const d = new Date(2026, 0, 5, 7, 3, 41, 512);
    expect(localDate(d)).toBe('2026-01-05');
    expect(localMinute(d)).toBe('2026-01-05T07:03');
  });

  it('accepts real dates and minutes only', () => {
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2026-1-5')).toBe(false);
    expect(isValidDate('0000-01-01')).toBe(true);
    expect(isValidDate('0099-02-29')).toBe(false);
    expect(isValidLocalMinute('2026-11-17T08:30')).toBe(true);
    expect(isValidLocalMinute('2026-11-17T24:00')).toBe(false);
    expect(isValidLocalMinute('2026-11-17T08:30:00')).toBe(false);
  });

  it('adds days across months, years and daylight saving changes', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', -1)).toBe('2026-10-24');
  });
});

describe('stored times', () => {
  it('have milliseconds, a real date and time, and an offset from -12:00 to +14:00', () => {
    expect(isValidTime('2026-11-17T08:30:41.512+01:00')).toBe(true);
    expect(isValidTime('2026-11-17T08:30:41.512-12:00')).toBe(true);
    expect(isValidTime('2026-11-17T08:30:41.512+14:00')).toBe(true);
    expect(isValidTime('2026-11-17T08:30:41.512+05:45')).toBe(true);
    expect(isValidTime('2026-11-17T08:30:41.512+00:00')).toBe(true);
    expect(isValidTime('2026-11-17T08:30:41.512Z')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:41.512-00:00')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:41.512+14:01')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:41.512-12:30')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:41.512+01:60')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:41+01:00')).toBe(false);
    expect(isValidTime('2026-11-17T08:30+01:00')).toBe(false);
    expect(isValidTime('2026-02-30T08:30:41.512+01:00')).toBe(false);
    expect(isValidTime('2026-11-17T24:00:00.000+01:00')).toBe(false);
    expect(isValidTime('2026-11-17T08:60:00.000+01:00')).toBe(false);
    expect(isValidTime('2026-11-17T08:30:60.000+01:00')).toBe(false);
    expect(isValidTime(1795895103207)).toBe(false);
  });

  it('are made in the zone of their moment, with its summer time', () => {
    expect(toTime(new Date('2026-11-17T07:30:41.512Z'))).toBe('2026-11-17T08:30:41.512+01:00');
    expect(toTime(new Date('2026-07-17T07:30:41.512Z'))).toBe('2026-07-17T09:30:41.512+02:00');
    // 23:30 UTC is already the next local day
    expect(toTime(new Date('2026-11-17T23:30:00.000Z'))).toBe('2026-11-18T00:30:00.000+01:00');
    // the same moment, as a string
    const t = toTime(new Date('2026-03-29T01:59:59.999Z'));
    expect(Date.parse(t)).toBe(Date.parse('2026-03-29T01:59:59.999Z'));
    expect(isValidTime(t)).toBe(true);
  });

  it('give their local date and minute from the string, whatever zone the device is in', () => {
    expect(localDateOf('2026-11-17T23:30:00.000-05:00')).toBe('2026-11-17');
    expect(localMinuteOf('2026-11-17T08:30:41.512+09:00')).toBe('2026-11-17T08:30');
  });

  it('change only their minute when a local minute is set, in the zone then', () => {
    const logged = '2026-11-17T08:30:41.512+01:00';
    expect(atLocalMinute('2026-11-17T12:05', logged)).toBe('2026-11-17T12:05:41.512+01:00');
    expect(atLocalMinute('2026-07-01T12:05', logged)).toBe('2026-07-01T12:05:41.512+02:00');
    // logged in another zone: the minute is set in the device's zone
    expect(atLocalMinute('2026-11-17T12:05', '2026-11-17T08:30:41.512+09:00')).toBe(
      '2026-11-17T12:05:41.512+01:00',
    );
    // a minute that the clock change skips
    expect(atLocalMinute('2026-03-29T02:30', logged)).toBe('2026-03-29T03:30:41.512+02:00');
  });
});
