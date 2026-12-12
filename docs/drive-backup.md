# Drive backup

After each change, kcal writes its backup to one file in my Google Drive. Status (2026-11-29):
**built on the branch `drive-backup`, not tried on the phone yet.**

This is the first, smaller step of [gemini-and-drive.md](gemini-and-drive.md): one file, the
backup, one way. The folder for Gemini comes later and is its own thing.

## States

Four things decide what Settings shows; each is independent of the others:

- **Setup**: not set, working, or stopped. Saved.
- **Signed in**: kcal has a token. Memory only (an hour at most, gone on a restart).
- **Changed since the last backup**: saved, tracked also while stopped.
- **Online**: from the browser.

**Working means no tap is needed**: a backup went, or goes by itself. Whatever needs a tap is
**Stopped**, with Resume.

| Setup   | When                                                         | Buttons                |
| ------- | ------------------------------------------------------------ | ---------------------- |
| not set | no setup                                                     | Set up                 |
| working | backed up, backing up, offline, a passing Drive error        | Stop (double tap)      |
| working | signed out with nothing changed                              | Stop (double tap)      |
| stopped | the user's Stop                                              | Resume, Reset (double) |
| stopped | a change while signed out (computed, not saved)              | Resume, Reset (double) |
| stopped | kcal's own reason: file gone, another account, access denied | Resume, Reset (double) |

- **Offline** and a **passing Drive error** (a server error, a rate limit) stay working: the
  backup goes again on the next change, when the app is opened, or when the network is back.
- **Resume** signs in if needed (straight to the setup's account), checks it is that account,
  and backs up.
- **Reset** forgets the setup and the token; the file stays in Drive. To change the file or the
  account: Reset, then Set up.
- **A dot** on the menu button, on Settings in the menu and on the Google Drive heading: while
  it is stopped for a reason other than the user's Stop, the way to Resume. The buttons' labels
  add "Drive backup stopped". No line under the header.

## Set up

1. **Set up**: Google's sign-in, always with its account chooser.
2. kcal asks Drive for the account's email and lists kcal's backup files there.
3. **The "Back up to" popup**: the account; kcal's files, newest first, each with when it
   changed ("the one you choose is replaced by this phone's data"); a **New file** name
   (`kcal-backup.json` offered; trimmed, `.json` added; a name already taken says so); Cancel.
4. **An existing file** is saved as the setup and overwritten at once. **A new file** is
   created with the backup in it. Cancel saves nothing.

New files go to the top of My Drive. Moving or renaming the file in Drive is fine: kcal knows
it by its id, and shows the new name after the next backup.

## Backups

- **After each write** to the store (a save, an import, Delete all data), "changed" is saved,
  and while working the backup goes 2 seconds after the last write: writes close together make
  one upload. The file gets the same bytes as Export ([backup-format.md](backup-format.md)).
- **Only a backup that import takes.** Export checks the data. On damaged data it fails, so
  nothing goes: the Drive file keeps the last good backup, and the backup stays owed. A rescue
  file (backup-format.md) never goes to Drive.
- **One file, overwritten.** Drive keeps older versions in the file's version history (about
  30 days or 100 versions).
- **Never read back.** To restore: download the file from Drive and use Import.

## The setup (device settings)

`drive-backup` in `kcal-settings`, never in a backup:

```json
{
  "account": "you@gmail.com",
  "changed_since_last_backup": false,
  "file": { "id": "1AbC…", "name": "kcal-backup.json" },
  "last_backup_at": 1795895103207,
  "on": true
}
```

- No setup: not set. `on: false`: stopped.
- `stopped_because`: `gone`, `wrong_account` or `access` when kcal stopped it; missing when the
  user did. Cleared by Resume.
- `last_backup_at`: missing until the first backup.

## Sign-in

- **Google Identity Services, token model**, in the browser: a sign-in gives an access token
  for an hour, kept in memory only (not saved, for now: see how often a sign-in is asked). There
  is no refresh token without a server.
- **Set up** asks with the account chooser (`prompt=select_account`); **Resume** goes straight
  to the setup's account (`login_hint`), and Google's popup closes by itself when access is
  already granted.
- **Scope `drive.file`**: kcal sees only the files it created. Non-sensitive: no Google review.
  kcal's backup files carry the app property `kcal=backup`, so the list finds only them.
- **The account**: the sign-in doesn't say which; kcal asks Drive (`about`, the user's email).
- **The OAuth client**: Google Cloud project "kcal", a Web client for the origins
  `https://zheka.github.io`, `http://localhost:5280` (dev) and `http://localhost:4280`
  (preview), the Drive API on, the consent screen in Testing with me as a test user. Its id is in
  `src/config.ts` (public, not a secret).

## Code

- `src/drive/api.ts`: the Drive REST calls (account, list, create, update), plain `fetch`.
- `src/drive/auth.ts`: the sign-in; loads Google's script when needed (ahead when there is a
  setup, so a tap opens the popup at once).
- `src/drive/backup.ts`: the setup, what the screens show (`view`), when a backup goes;
  `watchWrites` notes the store's writes.
- `src/ui/DriveBackup.tsx`: the Settings section, the popup, and the dot.

## To try on the phone

- Google's sign-in popup in the installed app (standalone): does it open and come back?
- How often a sign-in is asked in a normal day.
- A backup from the phone, then the file's version history in Drive.
- The account's email from Drive with `drive.file` access.
