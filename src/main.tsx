import { render } from 'preact';
import { createStore } from './data/store';
import { registerServiceWorker, requestPersistentStorage } from './pwa';
import { App } from './ui/App';
import { StoreContext } from './ui/snapshot';
// Roboto, the Pixel's own font, shipped with the app so it looks the same on every device,
// in development and in the layout tests.
import '@fontsource-variable/roboto/wght.css';
import './style.css';

const root = document.getElementById('app');
if (!root) throw new Error('#app not found');

/** Shows the app on the store of the database `kcal`: each screen reads its own data. */
function start(): void {
  render(
    <StoreContext.Provider value={createStore()}>
      <App />
    </StoreContext.Provider>,
    root!,
  );
}

if (import.meta.env.DEV) {
  // Development: show the app in a phone-sized frame on desktop browsers (see dev/phoneFrame.ts).
  void import('./dev/phoneFrame').then(
    ({ showBackToPhoneLink, showPhoneFrame, wantsFullWidth, wantsPhoneFrame }) => {
      if (wantsPhoneFrame()) {
        showPhoneFrame();
      } else {
        start();
        if (wantsFullWidth()) showBackToPhoneLink();
      }
    },
  );
} else {
  start();
}
registerServiceWorker();
requestPersistentStorage();
