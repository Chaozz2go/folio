# Sicherung, Verlauf und Gliederung

Approved in chat on 2026-11-30.

## Why

Folio holds the user's real work (a long editing report, books). Today nothing protects
against an accidental overwrite or deletion. Long pages also need too much scrolling.

## What

### 1a. Automatic backup
- At most once a day, at app start (in the background), Folio zips the whole shelf.
- It writes the zip to `<Regalname> Sicherungen/Sicherung YYYY-MM-DD HH-MM-SS.zip`,
  next to the shelf folder (portable: next to `Bücherregal`).
- The zip contains every file of the shelf except `.buchapp/pdftext` (a cache) and
  half-written temp files. Page versions (`.buchapp/verlauf`) are included.
- Folio keeps the 14 newest backups and deletes older ones.
- The shelf view has two buttons: „Jetzt sichern“ and „Sicherungen öffnen“ (opens the folder).

### 1b. Page history
- Before a save overwrites a page, Folio keeps the old text as a version if the newest
  version is older than 10 minutes, or if there is none yet. Identical text is not kept twice.
- Versions are plain files: `.buchapp/verlauf/<page id>/<unix ms>.md`.
- Versions older than 30 days are deleted when a new one is written.
- When the app renames or renumbers books, chapters or pages, the history folders move
  with them, using the same rename log as the reference rewriting.
- The page toolbar gets „Verlauf“. It opens a dialog that lists versions (date and time),
  shows the selected one as text, and has „Wiederherstellen“. Restoring always keeps the
  current text as a version first, so nothing is lost.

### 2. Outline
- Next to a text page, a narrow bar lists the page's headings, indented by level.
- A click scrolls to the heading. The section currently in view is highlighted.
- The bar is shown only with at least two headings. It can be collapsed (remembered).
  It is hidden in narrow windows.

## Approaches

- Backup as zip vs. copying the folder: a zip is one file per day and easy to hand around.
  Chosen: zip.
- History in a database vs. plain files: plain files match Folio's core rule (everything
  stays readable files). Chosen: files under `.buchapp/verlauf`, mirroring the page path,
  so renames are replayed on the mirror.
- Restoring in the frontend (set the editor content and save) vs. a backend command:
  a backend command can force the extra version and returns the text. The editor
  then loads it like a fresh load. Chosen: backend command `restore_version`.

## Left to the builder
- Exact styling of the dialog and outline bar.
- Backups including large videos get big; that is accepted for now.
