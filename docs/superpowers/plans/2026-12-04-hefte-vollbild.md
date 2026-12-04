# Hefte-Buch, Vollbild, Sicherungs-Schalter, EPUB – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Zeitschriften-PDFs und EPUBs in einem Buch „Hefte“ sammeln und lesen, jedes Buch im Vollbild lesen, einzelne Bücher aus den Sicherungen nehmen.

**Architecture:** Hefte sind ein normales Buch (`"art": "hefte"`, Kapitel = Jahr, Seite = Heft). Eine Übersicht mit Titelbildern ersetzt die erste Seite wie bei Akte/Incidents. Der Sicherungs-Schalter steht als `"sicherung": false` in `buch.json`; `backup.rs` überspringt solche Buchordner beim Zippen, beim Fingerabdruck und beim Wiederherstellen. EPUB wird eine vierte Seitenart, gerendert mit foliate-js unter strenger CSP.

**Tech Stack:** Tauri 2 (Rust), React 19 + TS, Vitest/jsdom, pdf.js, foliate-js.

**Spec:** `docs/superpowers/specs/2026-12-04-hefte-vollbild-design.md`

## Global Constraints

- Oberfläche und Meldungen auf Deutsch, im Ton des restlichen Folio.
- `buch.json`-Schlüssel deutsch: `"art": "hefte"`, `"sicherung": false`.
- Titelbilder: `<Buchordner>/.titelbilder/<Seitentitel>.jpg`, ca. 300 px breit.
- Lesestand: `localStorage`, Schlüssel `folio.lesestand.` + JSON `[shelfPath, pageId]`.
- EPUB-Skripte laufen nie: CSP `script-src` bleibt `'self' 'wasm-unsafe-eval'`, `frame-src` nur `'self' blob:`.
- Tests: `npx vitest run`, Rust: `CARGO_INCREMENTAL=0 CARGO_TARGET_DIR=/home/claude/folio/src-tauri/target cargo test` in `src-tauri`; Clippy-Basislinie 16 Warnungen.

## Review Focus

1. Ein Heft-Buch mit 200 PDFs öffnen: die Übersicht erzeugt Titelbilder nur für sichtbare Karten, nacheinander, nie alle gleichzeitig.
2. Wiederherstellen einer Sicherung, während ein ausgenommenes Buch existiert, das in der Sicherung (älter) ebenfalls steckt: das aktuelle bleibt, nichts geht verloren.
3. Drop eines Stapels mit Nicht-PDFs, Duplikaten und 100-MB-Dateien: keine Blockade, Fortschritt, Bericht am Ende.
4. Vollbild verlassen über Esc, Buchwechsel oder Fensterschließen: das Fenster ist danach nie im Vollbild hängen geblieben.
5. Ein EPUB mit `<script>`: das Skript läuft nicht (CSP), Links nach außen öffnen im Browser.

---

### Task 1: Bücher aus Sicherungen nehmen (Backend)

**Files:** `src-tauri/src/backup.rs`, `src-tauri/src/shelf/scan.rs`, `src-tauri/src/shelf/mod.rs`, `src-tauri/src/shelf/ops.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`

**Interfaces – Produces:**
- `BookSummary.backup: bool` (serde `backup`), aus `buch.json` `"sicherung"` (fehlt → `true`).
- `ops::set_book_backup(root, book_id, on: bool) -> Result<BookSummary>` (schreibt `"sicherung": false` oder entfernt den Schlüssel).
- `backup::kept_out(dir: &Path) -> bool` – Ordner hat `buch.json` mit `"sicherung": false`.
- `backup::not_backed_up(root) -> Vec<(String /*Titel*/, u64 /*Bytes*/)>`.
- Command `set_book_backup(book_id, on)`, `BackupInfo.not_backed_up: Vec<{title, bytes}>`.

- [ ] Tests (RED): `write_zip_leaves_out_books_kept_out`, `state_ignores_changes_in_kept_out_books`, `restore_keeps_current_kept_out_books` (aktuelles Buch bleibt, auch wenn die Sicherung eine ältere Fassung enthält), `scan_reads_sicherung_flag`, `set_book_backup_toggles_key`.
- [ ] Umsetzen: in `write_zip` und `state_of` beim Abstieg in einen Ordner `kept_out` prüfen und überspringen; in `restore` vor dem Tausch die ausgenommenen Buchordner (Tiefe ≤ 2, relativ) merken, nach dem Hereinholen eine evtl. mitgebrachte Fassung nach `WORK/ersetzt` schieben und die aktuelle aus `aside` zurückholen.
- [ ] `cargo test` grün, Clippy ≤ 16, Commit.

### Task 2: Sicherungs-Schalter in der Oberfläche

**Files:** `src/api/types.ts`, `src/api/shelf.ts`, `src/shelf/BookMenu.tsx`, `src/shelf/ShelfView.tsx`, `src/shelf/LibraryPages.tsx` (+ Tests)

- [ ] Tests: BookMenu zeigt `menuitemcheckbox` „In Sicherungen aufnehmen“ mit `aria-checked`; Klick ruft `setBookBackup(id, !on)`; BackupsPanel zeigt „Nicht gesichert: Hefte (3,4 GB)“.
- [ ] Umsetzen, Vitest grün, Commit.

### Task 3: Vollbild

**Files:** `src/book/useFullscreen.ts` (neu), `src/book/BookView.tsx`, `src/book/TabBar.tsx`, `src/pdf/PdfView.tsx`, `src/styles/*.css`, `src-tauri/capabilities/default.json`

**Interfaces – Produces:** `useFullscreen(active: boolean): { on: boolean; toggle(): void; exit(): void }` – setzt `getCurrentWindow().setFullscreen`, Klasse `folio-fullscreen` auf `<html>`, beendet bei Unmount/Buchwechsel.

- [ ] Tests: F11 schaltet an/aus, Esc beendet, Menüpunkt „Vollbild“, Unmount ruft `setFullscreen(false)`; PdfView: im Vollbild springen →/Bild ab um eine PDF-Seite, am letzten PDF-Blatt übernimmt `useFlip` (nächste Seite).
- [ ] CSS: `html.folio-fullscreen` blendet `.app-nav`, `.titlebar`, Tabs, Krümel, Sidebar, TabBar aus; schwebende Leiste oben bei Mausbewegung (Titel, ‹ ›, „Vollbild beenden“).
- [ ] Capabilities: `core:window:allow-set-fullscreen`, `core:window:allow-is-fullscreen`.
- [ ] Vitest grün, Commit.

### Task 4: Hefte-Buch (Backend)

**Files:** `src-tauri/src/shelf/hefte.rs` (neu), `src-tauri/src/shelf/mod.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`

**Interfaces – Produces:**
- `KIND = "hefte"`, `NO_YEAR = "Ohne Jahr"`, `COVERS = ".titelbilder"`.
- `issue_of(stem: &str) -> (Option<u16> /*Jahr*/, Option<u16> /*Ausgabe*/)`.
- `create_hefte(root, title) -> Result<BookSummary>` (art, farbe, untertitel „Zeitschriften und PDF-Hefte“, symbol, `sicherung:false`, keine leere Seite).
- `add_heft(root, book_id, file_name, write: impl FnOnce(&Path)->io::Result<()>) -> Result<Page>`; Wrapper für Pfad und Bytes. Nur `.pdf` (Task 6: `.epub`). Duplikat (Titel, ohne Groß/Klein) → `ShelfError::Invalid("„X“ ist schon im Buch.")`.
- Jahres-Kapitel absteigend, „Ohne Jahr“ am Ende; Einfügeposition nach Ausgabe, dann Name.
- `covers(root, book_id) -> Vec<HeftCover{page_id, cover: Option<String>}>` (Pfad nur, wenn Bild neuer als Datei), `save_cover(root, page_id, bytes)`.
- Commands: `create_hefte`, `import_heft(book_id, path)`, `import_heft_bytes` (Upload, Header `x-book-id`, `x-file-name`), `heft_covers(book_id)`, `save_heft_cover` (Upload, `x-page-id`).

- [ ] Tests: `issue_of` für `ct.25.03`, `c't 2025-03`, `iX_2024_05`, `Make 4-2023`, `Sonderheft` → (None, None), `2025` allein; `add_heft_sorts_into_year_chapters`, `add_heft_refuses_duplicates`, `add_heft_rejects_non_pdf`, `covers_are_stale_when_pdf_is_newer`, `create_hefte_is_kept_out_of_backups`.
- [ ] `cargo test` grün, Commit.

### Task 5: Hefte-Buch (Oberfläche)

**Files:** `src/hefte/HefteView.tsx`, `src/hefte/cover.ts`, `src/hefte/readingState.ts`, `src/hefte/hefte.css` (neu), `src/api/shelf.ts`, `src/shelf/NewBookDialog.tsx`, `src/shelf/ShelfView.tsx`, `src/book/BookView.tsx`, `src/pdf/PdfView.tsx`, Anleitung `src-tauri/guide/03 Finden und Ordnen/…Hefte.md` + `guide.rs`

**Interfaces – Produces:**
- `readingState`: `savePosition(shelf, pageId, {page?: number, cfi?: string, fraction: number})`, `loadPosition(shelf, pageId)`.
- `renderCover(bytes): Promise<Blob>` (pdf.js Seite 1 → JPEG 300 px).
- `HefteView({bookId, book, onOpenPage, onError})`.

- [ ] Tests: Übersicht gruppiert nach Kapiteln mit Überschrift „2025“; fehlendes Titelbild wird erst erzeugt, wenn die Karte sichtbar wird (IntersectionObserver-Mock) und einzeln nacheinander; Drop von 3 Dateien (1 PDF, 1 .txt, 1 Duplikat) zeigt Fortschritt und Bericht „1 übernommen, 2 übersprungen“; Fortschrittsbalken aus `loadPosition`; PdfView speichert und stellt die PDF-Seite wieder her; NewBookDialog bietet „Hefte“; BookView zeigt bei `kind==="hefte"` ohne Seite die Übersicht.
- [ ] Vitest grün, Commit.

### Task 6: EPUB als Seitenart (Backend)

**Files:** `src-tauri/src/shelf/mod.rs`, `scan.rs`, `ops.rs`, `hefte.rs`, `src-tauri/src/search.rs`, `src-tauri/tauri.conf.json`

- [ ] Tests: `scan_lists_epub_pages` (Kind `Epub` auch ohne Nummer), `import_into_chapter_epub_is_epub_page`, `add_heft_accepts_epub`, `store_text_accepts_epub`, `pages_missing_text_includes_epub`.
- [ ] `PageKind::Epub` (serde `epub`); CSP `frame-src 'self' blob:`, `font-src` + `blob:`.
- [ ] `cargo test` grün, Commit.

### Task 7: EPUB-Leser (Oberfläche)

**Files:** `package.json` (foliate-js 1.0.1), `src/epub/EpubView.tsx`, `src/epub/foliate.ts`, `src/epub/epubText.ts`, `src/api/types.ts`, `src/book/BookView.tsx`, `src/book/Sidebar.tsx`, `src/book/TabBar.tsx`, `src/hefte/cover.ts`, `src/export/collect.ts`, Hintergrund-Textauslese

- [ ] Tests (foliate gemockt): EpubView öffnet das Buch, A−/A+ ändern Schriftgröße, Inhaltsverzeichnis springt, ←/→ blättern, `relocate` speichert CFI und Fortschritt, Wiederöffnen geht zur CFI; am Ende übergibt es an das Seitenblättern; externe Links gehen an `openUrl`; Titelbild aus `book.getCover()`, sonst Titelkarte; Export überspringt EPUB mit Hinweis.
- [ ] Vitest grün, im Preview-Harness mit einem Test-EPUB prüfen (Anzeige, Skript läuft nicht), Commit.

### Task 8: Abschluss

- [ ] Anleitung (Hefte, Vollbild, Sicherungs-Schalter), Release-Notes `docs/release-notes/v0.22.0.md`, Version 0.22.0 in allen fünf Dateien.
- [ ] Ganze Suite, Clippy, Review durch frischen Reviewer, ein Fix-Durchgang, Merge nach main, Push.
