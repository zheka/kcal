import { GOOGLE_CLIENT_ID } from '../config';

/**
 * Sign-in for the Drive backup (docs/drive-backup.md): Google Identity Services' token model in
 * the browser. A sign-in gives an access token for about an hour, kept in memory only; there is
 * no long-term token, so after it expires the next backup waits for a tap on Sign in. A sign-in
 * opens Google's popup, so it runs only from a tap.
 */

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export type SignIn =
  | { ok: true; token: string }
  /** Drive access was unticked on Google's consent screen. */
  | { ok: false; reason: 'access' }
  | { ok: false; reason: 'failed'; message: string };

export interface SignInOptions {
  /** Always show Google's account chooser (Set up). */
  chooseAccount?: boolean;
  /** The account to go straight to (Resume). */
  account?: string | undefined;
}

export interface DriveAuth {
  /** The token, while it is valid. */
  token(): string | undefined;
  /** Signs in (from a tap): Google's popup, closed at once when already allowed. */
  signIn(options?: SignInOptions): Promise<SignIn>;
  /** Forgets the token: Drive refused it. */
  drop(): void;
  /** Loads Google's script ahead, so a tap's sign-in opens its popup at once. */
  preload(): void;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(options?: { prompt?: string; login_hint?: string }): void;
}
interface Gis {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): TokenClient;
      hasGrantedAllScopes(response: TokenResponse, scope: string): boolean;
    };
  };
}

const SCRIPT = 'https://accounts.google.com/gsi/client';
/** A token is used until a minute before Google says it expires. */
const MARGIN_MS = 60_000;

let script: Promise<Gis> | undefined;

function loadGis(): Promise<Gis> {
  return (script ??= new Promise<Gis>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = SCRIPT;
    el.async = true;
    el.onload = () => {
      const gis = (window as unknown as { google?: Gis }).google;
      if (gis?.accounts?.oauth2) resolve(gis);
      else reject(new Error('Google sign-in did not load'));
    };
    el.onerror = () => reject(new Error('Could not load Google sign-in (offline?)'));
    document.head.append(el);
  }).catch((error: unknown) => {
    script = undefined; // the next tap tries again
    throw error;
  }));
}

/** Why a sign-in failed, for the user. */
function popupMessage(type: string | undefined): string {
  if (type === 'popup_closed') return 'Sign-in was closed';
  if (type === 'popup_failed_to_open') return 'The sign-in window did not open';
  return 'Sign-in failed';
}

export function createDriveAuth(now: () => number = Date.now): DriveAuth {
  let current: { token: string; expiresAt: number } | undefined;

  async function signIn(options: SignInOptions): Promise<SignIn> {
    let gis: Gis;
    try {
      gis = await loadGis();
    } catch (error) {
      return { ok: false, reason: 'failed', message: (error as Error).message };
    }
    return new Promise<SignIn>((resolve) => {
      const client = gis.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: DRIVE_SCOPE,
        callback: (response) => {
          if (response.error || !response.access_token) {
            const message = response.error_description ?? response.error ?? 'Sign-in failed';
            resolve({ ok: false, reason: 'failed', message });
            return;
          }
          if (!gis.accounts.oauth2.hasGrantedAllScopes(response, DRIVE_SCOPE)) {
            resolve({ ok: false, reason: 'access' });
            return;
          }
          const seconds = Number(response.expires_in) || 3600;
          current = { token: response.access_token, expiresAt: now() + seconds * 1000 };
          resolve({ ok: true, token: response.access_token });
        },
        error_callback: (error) =>
          resolve({ ok: false, reason: 'failed', message: popupMessage(error.type) }),
      });
      client.requestAccessToken({
        prompt: options.chooseAccount ? 'select_account' : '',
        ...(options.account && { login_hint: options.account }),
      });
    });
  }

  return {
    token: () => (current && now() < current.expiresAt - MARGIN_MS ? current.token : undefined),
    // Each tap its own request, never one shared: Google may never answer a popup it lost
    // track of, and a shared request would then hold every later tap.
    signIn: (options = {}) => signIn(options),
    drop: () => {
      current = undefined;
    },
    preload: () => void loadGis().catch(() => undefined),
  };
}
