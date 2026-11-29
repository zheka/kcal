/**
 * The few calls of the Drive REST API (v3) that the Drive backup makes (docs/drive-backup.md),
 * with an access token of the `drive.file` scope: kcal sees only the files it created. Nothing
 * throws: each call gives its file(s) or why it failed.
 */

export interface DriveFile {
  id: string;
  name: string;
  /** When the file last changed, in ms; 0 when Drive didn't say. */
  modifiedAt: number;
}

export type DriveFailure =
  /** The token expired or was revoked: sign in again. */
  | { ok: false; reason: 'auth' }
  /** The file is deleted or in the trash. */
  | { ok: false; reason: 'missing' }
  /** The token lacks Drive access (unticked on Google's consent screen). */
  | { ok: false; reason: 'access' }
  /** No network. */
  | { ok: false; reason: 'offline' }
  | { ok: false; reason: 'error'; message: string };

export type DriveResult<T> = { ok: true; value: T } | DriveFailure;

export interface DriveApi {
  /** The email of the account the token is for. */
  account(token: string): Promise<DriveResult<string>>;
  /** The backup files kcal created, the newest first. */
  list(token: string): Promise<DriveResult<DriveFile[]>>;
  /** A new backup file `name` with `text`. */
  create(token: string, name: string, text: string): Promise<DriveResult<DriveFile>>;
  /** The file's content replaced by `text`. */
  update(token: string, id: string, text: string): Promise<DriveResult<DriveFile>>;
}

const ABOUT = 'https://www.googleapis.com/drive/v3/about';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,name,modifiedTime,trashed';
/** Marks kcal's backup files, so the list finds only them (not other files kcal may write). */
const MARK = { key: 'kcal', value: 'backup' };

type Fetch = typeof fetch;
type Raw = { id?: unknown; name?: unknown; modifiedTime?: unknown; trashed?: unknown };

function fileOf(raw: Raw): DriveFile {
  const modified = typeof raw.modifiedTime === 'string' ? Date.parse(raw.modifiedTime) : NaN;
  return {
    id: String(raw.id),
    name: typeof raw.name === 'string' ? raw.name : '',
    modifiedAt: Number.isFinite(modified) ? modified : 0,
  };
}

/** Google's reasons for a token without the scope (403), as opposed to a rate limit. */
const NO_ACCESS = new Set([
  'insufficientPermissions',
  'insufficientFilePermissions',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
]);

type ErrorBody = {
  error?: { message?: unknown; errors?: { reason?: unknown }[]; details?: { reason?: unknown }[] };
};

/** A failed response: no access, or Drive's own message (or the status). */
async function failureOf(response: Response): Promise<DriveFailure> {
  let body: ErrorBody = {};
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    // not JSON: the status says it
  }
  const reasons = [...(body.error?.errors ?? []), ...(body.error?.details ?? [])].map(
    (e) => e.reason,
  );
  if (response.status === 403 && reasons.some((r) => NO_ACCESS.has(String(r)))) {
    return { ok: false, reason: 'access' };
  }
  const message = body.error?.message;
  return {
    ok: false,
    reason: 'error',
    message: typeof message === 'string' ? message : `HTTP ${response.status}`,
  };
}

export function createDriveApi(fetchFn: Fetch = (...args) => fetch(...args)): DriveApi {
  /** A call: its JSON on success, or the failure. */
  async function call<T>(url: string, init: RequestInit, token: string): Promise<DriveResult<T>> {
    let response: Response;
    try {
      response = await fetchFn(url, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      return navigator.onLine
        ? { ok: false, reason: 'error', message: (error as Error).message }
        : { ok: false, reason: 'offline' };
    }
    if (response.status === 401) return { ok: false, reason: 'auth' };
    if (response.status === 404) return { ok: false, reason: 'missing' };
    if (!response.ok) return failureOf(response);
    return { ok: true, value: (await response.json()) as T };
  }

  /** A written file: a trashed one is missing (Drive writes it without a word). */
  const written = (result: DriveResult<Raw>): DriveResult<DriveFile> => {
    if (!result.ok) return result;
    if (result.value.trashed === true) return { ok: false, reason: 'missing' };
    return { ok: true, value: fileOf(result.value) };
  };

  return {
    async account(token) {
      const result = await call<{ user?: { emailAddress?: unknown } }>(
        `${ABOUT}?fields=user(emailAddress)`,
        {},
        token,
      );
      if (!result.ok) return result;
      const email = result.value.user?.emailAddress;
      return typeof email === 'string'
        ? { ok: true, value: email }
        : { ok: false, reason: 'error', message: 'Drive did not say which account' };
    },

    async list(token) {
      const q = `appProperties has { key='${MARK.key}' and value='${MARK.value}' } and trashed=false`;
      const params = new URLSearchParams({
        q,
        orderBy: 'modifiedTime desc',
        fields: `files(${FIELDS})`,
        pageSize: '50',
        spaces: 'drive',
      });
      const result = await call<{ files?: Raw[] }>(`${FILES}?${params}`, {}, token);
      if (!result.ok) return result;
      return { ok: true, value: (result.value.files ?? []).map(fileOf) };
    },

    async create(token, name, text) {
      const boundary = `kcal-${crypto.randomUUID()}`;
      const metadata = {
        name,
        mimeType: 'application/json',
        appProperties: { [MARK.key]: MARK.value },
      };
      const body =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${boundary}--`;
      return written(
        await call<Raw>(
          `${UPLOAD}?uploadType=multipart&fields=${FIELDS}`,
          {
            method: 'POST',
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body,
          },
          token,
        ),
      );
    },

    async update(token, id, text) {
      return written(
        await call<Raw>(
          `${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&fields=${FIELDS}`,
          { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text },
          token,
        ),
      );
    },
  };
}
