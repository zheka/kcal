import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { addShare } from './data/inbox';

/**
 * The app's service worker (docs/share-target.md): the app's files, cached for offline use, and
 * the share target. Built by vite-plugin-pwa (`injectManifest`), which fills in the file list.
 */

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[];
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Every navigation in the app gets index.html (routes are in the hash). The lab (/kcal/lab/,
// built on its own) isn't part of the app: it loads from the network, also typed without the
// slash (/kcal/lab), which GitHub Pages then redirects to /kcal/lab/.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [/^\/kcal\/lab(?:[/?]|$)/],
  }),
);

// The menu's "install the update now" (pwa.ts, workbox-window's messageSkipWaiting).
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// A share from another app: Android navigates here with a POST. Keep it in the inbox, then send
// the window to the app; the app takes the share when it starts (share.ts). The redirect carries
// nothing, and only after the write: a reload or Back never sends the share again.
registerRoute(
  ({ url }) => url.pathname === '/kcal/share',
  async ({ request }) => {
    const form = await request.formData();
    const field = (name: string) => {
      const v = form.get(name);
      return typeof v === 'string' ? v : '';
    };
    await addShare({
      at: Date.now(),
      title: field('title'),
      text: field('text'),
      url: field('url'),
      files: form.getAll('files').filter((f): f is File => typeof f !== 'string'),
    });
    return Response.redirect(new URL('./#/', self.registration.scope).href, 303);
  },
  'POST',
);
