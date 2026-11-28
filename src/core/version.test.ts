import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  fromDbVersion,
  isCompatible,
  parseSemver,
  parseVersionTag,
  toDbVersion,
  versionTag,
} from './version';

describe('versions', () => {
  it('parses semver and kcal tags, and nothing else', () => {
    expect(parseSemver('0.3.0')).toEqual([0, 3, 0]);
    expect(parseVersionTag('kcal 1.20.300')).toEqual([1, 20, 300]);
    for (const bad of ['0.3', '0.3.0.1', 'v0.3.0', '0.3.1000', ''])
      expect(parseSemver(bad)).toBeNull();
    for (const bad of ['0.3.0', 'kcal0.3.0', 'Kcal 0.3.0', 3000, undefined]) {
      expect(parseVersionTag(bad)).toBeNull();
    }
    expect(versionTag([0, 3, 0])).toBe('kcal 0.3.0');
  });

  it('maps to the IndexedDB version and back', () => {
    expect(toDbVersion([0, 3, 0])).toBe(3000);
    expect(toDbVersion([1, 2, 3])).toBe(1_002_003);
    expect(fromDbVersion(1_002_003)).toEqual([1, 2, 3]);
    expect(fromDbVersion(1)).toEqual([0, 0, 1]);
  });

  it('orders versions', () => {
    expect(compareSemver([0, 3, 1], [0, 3, 0])).toBeGreaterThan(0);
    expect(compareSemver([0, 3, 0], [0, 4, 0])).toBeLessThan(0);
    expect(compareSemver([1, 0, 0], [0, 9, 9])).toBeGreaterThan(0);
    expect(compareSemver([0, 3, 0], [0, 3, 0])).toBe(0);
  });

  it('is compatible: the same major, or while 0.x, the same minor', () => {
    expect(isCompatible([0, 3, 0], [0, 3, 7])).toBe(true);
    expect(isCompatible([0, 3, 0], [0, 4, 0])).toBe(false);
    expect(isCompatible([1, 2, 0], [1, 5, 1])).toBe(true);
    expect(isCompatible([1, 0, 0], [2, 0, 0])).toBe(false);
    expect(isCompatible([0, 0, 1], [0, 3, 0])).toBe(false);
  });
});
