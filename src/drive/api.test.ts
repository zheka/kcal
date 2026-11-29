import { describe, expect, it, vi } from 'vitest';
import { createDriveApi } from './api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const FILE = { id: 'f1', name: 'kcal-backup.json', modifiedTime: '2026-11-28T10:00:00.000Z' };

describe('Drive API', () => {
  it("lists kcal's backup files with the token", async () => {
    const fetchFn = vi.fn(async () => json({ files: [FILE] }));
    const result = await createDriveApi(fetchFn).list('tok');
    expect(result).toEqual({
      ok: true,
      value: [{ id: 'f1', name: 'kcal-backup.json', modifiedAt: Date.parse(FILE.modifiedTime) }],
    });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const q = new URL(url).searchParams.get('q');
    expect(q).toContain("appProperties has { key='kcal' and value='backup' }");
    expect(q).toContain('trashed=false');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('creates a marked file with metadata and content in one request', async () => {
    const fetchFn = vi.fn(async () => json({ ...FILE, trashed: false }));
    const result = await createDriveApi(fetchFn).create('tok', 'kcal-backup.json', '{"a":1}\n');
    expect(result.ok).toBe(true);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('uploadType=multipart');
    expect(init.method).toBe('POST');
    const body = String(init.body);
    expect(body).toContain('"appProperties":{"kcal":"backup"}');
    expect(body).toContain('{"a":1}\n');
  });

  it("overwrites a file's content", async () => {
    const fetchFn = vi.fn(async () => json({ ...FILE, trashed: false }));
    await createDriveApi(fetchFn).update('tok', 'f1', 'text');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/upload\/drive\/v3\/files\/f1\?uploadType=media/);
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe('text');
  });

  it('says why a call failed', async () => {
    const api = (response: () => Promise<Response>) => createDriveApi(vi.fn(response));
    expect(await api(async () => json({}, 401)).update('t', 'f1', '')).toEqual({
      ok: false,
      reason: 'auth',
    });
    expect(await api(async () => json({}, 404)).update('t', 'f1', '')).toEqual({
      ok: false,
      reason: 'missing',
    });
    // Drive writes a trashed file without a word: it is missing all the same.
    expect(await api(async () => json({ ...FILE, trashed: true })).update('t', 'f1', '')).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(
      await api(async () => json({ error: { message: 'Rate limit' } }, 403)).update('t', 'f1', ''),
    ).toEqual({ ok: false, reason: 'error', message: 'Rate limit' });
    expect(
      await api(async () => {
        throw new TypeError('Failed to fetch');
      }).update('t', 'f1', ''),
    ).toEqual({ ok: false, reason: 'error', message: 'Failed to fetch' });
  });

  it('gives the account of the token', async () => {
    const fetchFn = vi.fn(async () => json({ user: { emailAddress: 'me@example.com' } }));
    expect(await createDriveApi(fetchFn).account('tok')).toEqual({
      ok: true,
      value: 'me@example.com',
    });
    expect(String((fetchFn.mock.calls[0] as unknown as [string])[0])).toContain(
      '/drive/v3/about?fields=user(emailAddress)',
    );
  });

  it('tells a token without Drive access from a rate limit', async () => {
    const forbidden = (reason: string) =>
      createDriveApi(
        vi.fn(async () => json({ error: { message: reason, errors: [{ reason }] } }, 403)),
      );
    expect(await forbidden('insufficientPermissions').update('t', 'f1', '')).toEqual({
      ok: false,
      reason: 'access',
    });
    expect(await forbidden('userRateLimitExceeded').update('t', 'f1', '')).toEqual({
      ok: false,
      reason: 'error',
      message: 'userRateLimitExceeded',
    });
  });
});
