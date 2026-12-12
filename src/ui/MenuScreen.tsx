import { FORMAT_VERSION } from '../data/store';
import { checkForUpdate, installUpdate, updateState, type UpdateState } from '../pwa';
import { DRIVE_DOT_LABEL, DriveDot, useDriveNeedsResume } from './DriveBackup';
import { paths, replaceRoute } from './router';

/**
 * Where to go (Library, Goals, Settings), and last the app's version, which also updates it.
 * An item opens its screen in place of the menu: the menu is a chooser, not a step back to, so
 * Close and back on that screen return to where the menu was opened from.
 */
export function MenuScreen() {
  const needsResume = useDriveNeedsResume();
  return (
    <div class="menu">
      <button type="button" class="menu-item" onClick={() => replaceRoute(paths.library())}>
        Library
      </button>
      <button type="button" class="menu-item" onClick={() => replaceRoute(paths.goals())}>
        Goals
      </button>
      <button
        type="button"
        class="menu-item"
        aria-label={needsResume ? `Settings, ${DRIVE_DOT_LABEL}` : undefined}
        onClick={() => replaceRoute(paths.settings())}
      >
        Settings
        {needsResume && <DriveDot />}
      </button>
      <AppVersion />
    </div>
  );
}

const STATUS: Record<UpdateState, string> = {
  unavailable: import.meta.env.DEV
    ? 'Updates work in the built app (npm run preview)'
    : 'Updates are not available in this browser',
  idle: 'Tap to check for updates',
  checking: 'Checking for updates…',
  'up-to-date': 'Up to date. Tap to check again',
  available: 'Update available: tap to install',
  installing: 'Installing the update…',
  offline: 'Offline: connect to check for updates',
  failed: 'Could not check for updates. Tap to try again',
};

/**
 * The format of the app's data and its build; a tap checks for an update, or installs one that
 * is ready.
 */
function AppVersion() {
  const state = updateState.value;
  const busy = state === 'checking' || state === 'installing' || state === 'unavailable';
  return (
    <button
      type="button"
      class={`menu-item version ${state === 'available' ? 'update' : ''}`}
      disabled={busy}
      onClick={() => void (state === 'available' ? installUpdate() : checkForUpdate())}
    >
      <span class="menu-item-title">App version</span>
      <span class="menu-item-detail">
        {FORMAT_VERSION} · {__APP_VERSION__}
      </span>
      <span class="menu-item-status" aria-live="polite">
        {STATUS[state]}
      </span>
    </button>
  );
}
