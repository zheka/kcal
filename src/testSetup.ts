import { afterAll } from 'vitest';

/**
 * Preact's hooks run effects after the next paint: a requestAnimationFrame, with a 100 ms
 * timer in case no frame comes. Wait for that timer before jsdom goes, else it calls
 * cancelAnimationFrame on a window that is no longer there (an unhandled error).
 */
afterAll(() => new Promise((resolve) => setTimeout(resolve, 150)));
