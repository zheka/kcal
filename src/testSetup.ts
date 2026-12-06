import { configure } from '@testing-library/preact';
import { afterAll } from 'vitest';

/**
 * How long findBy… and waitFor wait: 1 s by default, which a screen's first draw (a database
 * opened, modules loaded) can take when the whole suite runs at once. A test that passes
 * still ends as soon as what it waits for is there.
 */
configure({ asyncUtilTimeout: 5000 });

/**
 * Preact's hooks run effects after the next paint: a requestAnimationFrame, with a 100 ms
 * timer in case no frame comes. Wait for that timer before jsdom goes, else it calls
 * cancelAnimationFrame on a window that is no longer there (an unhandled error).
 */
afterAll(() => new Promise((resolve) => setTimeout(resolve, 150)));
