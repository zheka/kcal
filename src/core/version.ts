/**
 * Format versions (docs/storage.md, Start and failures): semver, written `kcal 0.3.0` in a
 * backup. The IndexedDB version is major × 1 000 000 + minor × 1 000 + patch.
 */

export type Semver = readonly [major: number, minor: number, patch: number];

/** `0.3.0` → [0, 3, 0]; null if it is not one. */
export function parseSemver(text: string): Semver | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** `kcal 0.3.0` → [0, 3, 0]; null if it is not a kcal version. */
export function parseVersionTag(tag: unknown): Semver | null {
  return typeof tag === 'string' && tag.startsWith('kcal ') ? parseSemver(tag.slice(5)) : null;
}

export const versionTag = ([major, minor, patch]: Semver): string =>
  `kcal ${major}.${minor}.${patch}`;

export const toDbVersion = ([major, minor, patch]: Semver): number =>
  major * 1_000_000 + minor * 1_000 + patch;

export const fromDbVersion = (n: number): Semver => [
  Math.floor(n / 1_000_000),
  Math.floor(n / 1_000) % 1_000,
  n % 1_000,
];

/** Below 0, the same, or above 0: as `a` is older than, the same as, or newer than `b`. */
export function compareSemver(a: Semver, b: Semver): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** The same major, or while 0.x, the same minor. */
export function isCompatible(a: Semver, b: Semver): boolean {
  return a[0] === b[0] && (a[0] > 0 || a[1] === b[1]);
}
