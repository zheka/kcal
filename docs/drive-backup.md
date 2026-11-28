# Drive backup

After each change, kcal writes its backup to one file in my Google Drive. Status (2026-11-28):
**built on the branch `drive-backup`, not tried on the phone yet.**

This is the first, smaller step of [gemini-and-drive.md](gemini-and-drive.md): one file, the
backup, one way. The folder for Gemini comes later and is its own thing.

## What it does

- **Settings → Google Drive → Choose a Drive file.** It signs in, then lists kcal's own backup
  files (from an earlier install, for example) with when each changed, and offers **Create new
  file** (`kcal-backup.json`). A chosen existing file is overwritten with this app's data at
  once.
- **After each write** to the store (a save, an import, Delete all data), a backup is owed. It
  goes up 2 seconds after the last write, so writes close together make one upload. The file
  gets the same bytes as Export ([backup-format.md](backup-format.md)).
- **One file, overwritten.** Drive keeps the older versions in the file's version history
  (about 30 days or 100 versions).
- **When it can't go now**, it stays owed (kept in the device settings, so it survives closing
  the app):
  - _no valid token_: a line under the header, **Drive backup is waiting · Sign in**. No popup
    opens without a tap.
  - _offline_: it goes when the app is open and online again (the `online` event, or the app
    becoming visible).
  - _the file is gone_ (deleted or in the trash): the line says so and leads to Settings to
    choose another.
- **Never read back.** To restore, download the file from Drive and use Import.
- **Stop** turns it off; the file stays in Drive.

## Sign-in

- **Google Identity Services, token model**, in the browser: a sign-in gives an access token
  for an hour, kept in memory only. There is no refresh token without a server, so after an
  hour (or a restart of the app) the next backup waits for one tap on Sign in. When access is
  already granted, Google's popup closes by itself.
- **Scope `drive.file`**: kcal sees only the files it created. Non-sensitive: no Google review.
  kcal's backup files carry the app property `kcal=backup`, so the list finds only them.
- **The OAuth client**: Google Cloud project "kcal", a Web client for the origins
  `https://zheka.github.io`, `http://localhost:5280` (dev) and `http://localhost:4280`
  (preview), the Drive API on, the consent screen in Testing with me as a test user. Its id is in
  `src/config.ts` (public, not a secret).

## Code

- `src/drive/api.ts`: the Drive REST calls (list, create, update), plain `fetch`.
- `src/drive/auth.ts`: the sign-in; loads Google's script when needed (ahead when a file is
  set, so a tap opens the popup at once).
- `src/drive/backup.ts`: what is owed and when it goes; `watchWrites` notes the store's
  writes. The setting `drive-backup` (device settings, never in a backup): the file, whether a
  backup is owed, when the last went.
- `src/ui/DriveBackup.tsx`: the Settings section and the shell's line.

## To try on the phone

- The sign-in popup in the installed app (standalone): does it open, and does it come back?
- How often a sign-in is asked in a normal day.
- A backup from the phone, then the file's version history in Drive.
