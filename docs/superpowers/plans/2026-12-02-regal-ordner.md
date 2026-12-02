# Regale als echte Ordner – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bücher können in Regal-Ordnern liegen (`Bücherregal/2025/Buch/01 Kapitel/…`), und alles in Folio funktioniert mit solchen Büchern genauso wie mit Büchern ohne Regal.

**Architecture:** Ein neues Backend-Modul `shelf/regal.rs` kennt Regal-Ordner und zerlegt Kennungen (`Buch` oder `Regal/Buch`, dahinter Kapitel und Seite). Jede Stelle, die heute „erster Teil = Buch“ oder „3 Teile = Seite“ annimmt, nutzt dieses Modul. Verweise werden als echter relativer Pfad von der Seite zum Ziel geschrieben. „In Regal stellen“ verschiebt den Buch-Ordner über die vorhandene Umbenennungs-Verfolgung (`with_links`), die Verweise, Verlauf, Kommentare und Lesezeichen nachzieht.

**Tech Stack:** Rust (Tauri 2), React 19 + TypeScript, Vitest, `cargo test`.

**Spec:** `docs/superpowers/specs/2026-12-02-regal-ordner-design.md`

## Global Constraints

- Kennzeichen eines Regal-Ordners: Datei `regal.json` im Ordner (Inhalt `{}` reicht).
- Ein Ordner ohne `regal.json` gilt als Regal, wenn er keine `buch.json` und keine nummerierten Unterordner hat, aber mindestens einen Unterordner, der ein Buch ist (mit `buch.json` oder nummerierten Unterordnern).
- Nur eine Regal-Ebene. `.buchapp` bleibt nur im Bücherregal-Ordner.
- Alte Markierungen (`"regal"` in `buch.json`) werden nur auf Knopfdruck „Regale als Ordner anlegen“ zu Ordnern.
- Leere Regale bleiben stehen; „Regal entfernen“ nur für leere.
- Privat ↔ Team: das Buch landet im gleichnamigen Regal (bei Bedarf angelegt).
- Oberflächentexte auf Deutsch. Clippy bleibt bei 13 Warnungen. Bekannte Fehlschläge bleiben unverändert: 3 PDF-Tests (Node 22), 2 Rust-Tests mit Windows-Pfaden.
- Version am Ende: 0.12.0.

## Review Focus

1. Ein im Explorer angelegter Ordner `2026` mit Büchern darin, aber ohne `regal.json`, erscheint als Regal; ein leerer neuer Ordner bleibt ein (leeres) Buch wie bisher. → Task 1
2. Ein Regal soll so heißen wie ein Buch ohne Regal (oder umgekehrt): Folio lehnt mit verständlicher Meldung ab, nichts wird verschoben. → Task 4
3. Ein Buch kommt in ein Regal, in dem es schon ein gleichnamiges Buch gibt: es bekommt `(2)`, nichts wird überschrieben. → Task 4
4. Verweise zwischen zwei Büchern im selben Regal, zwischen Regal und Buch ohne Regal, und nach dem Verschieben eines Buchs in beide Richtungen, zeigen weiter auf ihr Ziel. → Task 3
5. Im Team bearbeitet jemand eine Seite eines Buchs, das ein anderer in ein Regal stellen will: abgelehnt, wie heute beim Umbenennen. → Task 4

---

### Task 1: Regal-Erkennung und Kennungen (Backend)

**Files:**
- Create: `src-tauri/src/shelf/regal.rs`
- Modify: `src-tauri/src/shelf/mod.rs` (`pub mod regal;`)

**Interfaces:**
- Produces:
  - `pub const REGAL_FILE: &str = "regal.json";`
  - `pub enum Level { Regal, Book, Chapter, Page }` (derive `Debug, Clone, Copy, PartialEq, Eq`)
  - `pub fn is_regal(root: &Path, name: &str) -> bool`: Regel aus Global Constraints; `name` ist ein Ordnername direkt im Bücherregal.
  - `pub fn regale(root: &Path) -> Vec<String>`: Regal-Namen, sortiert ohne Groß/Klein.
  - `pub fn book_dirs(root: &Path) -> Vec<(String, PathBuf)>`: alle Bücher als (Kennung, Ordner), oben und in Regalen; versteckte Ordner ausgelassen.
  - `pub fn level(root: &Path, id: &str) -> Option<Level>`: aus der Zahl der Teile und ob der erste Teil ein Regal ist.
  - `pub fn book_of(root: &Path, id: &str) -> Option<String>`: Buch-Kennung zu Buch, Kapitel oder Seite; `None` für ein Regal.
  - `pub fn book_of_page(page_id: &str) -> &str` (alles außer den letzten zwei Teilen), `pub fn book_of_chapter(chapter_id: &str) -> &str` (alles außer dem letzten).
  - `pub fn regal_of(book_id: &str) -> Option<&str>`: erster Teil, wenn die Buch-Kennung zwei Teile hat.

- [ ] **Step 1: Tests schreiben** in `regal.rs` (`#[cfg(test)] mod tests`), mit `tempfile`:
  - `recognizes_marked_and_hand_made_regale`: `2025/regal.json` → Regal; `2026/Max/buch.json` ohne `regal.json` → Regal; `IT/01 K/` → kein Regal; leerer Ordner `Neu/` → kein Regal; `.buchapp/` → kein Regal.
  - `lists_books_on_top_and_in_regale`: `book_dirs` liefert `["2025/Max", "IT"]` (sortiert nach Kennung).
  - `splits_ids_by_level`: in obigem Aufbau `level("2025") == Regal`, `level("2025/Max") == Book`, `level("2025/Max/01 Akte") == Chapter`, `level("2025/Max/01 Akte/01 A.pdf") == Page`, `level("IT/01 K/01 S.md") == Page`; `book_of(root, "2025/Max/01 Akte/01 A.pdf") == Some("2025/Max")`, `book_of(root, "2025") == None`; `book_of_page("2025/Max/01 Akte/01 A.pdf") == "2025/Max"`, `book_of_chapter("IT/01 K") == "IT"`, `regal_of("2025/Max") == Some("2025")`, `regal_of("IT") == None`.
- [ ] **Step 2:** `cd src-tauri && cargo test regal` → schlägt fehl (Modul fehlt).
- [ ] **Step 3:** Modul implementieren (Signaturen oben).
- [ ] **Step 4:** `cargo test regal` → grün.
- [ ] **Step 5:** Commit `Regal-Ordner erkennen und Kennungen zerlegen`.

### Task 2: Bücher in Regalen lesen und bearbeiten (Backend-Gerüst)

**Files:**
- Modify: `src-tauri/src/shelf/scan.rs` (`scan_shelf`, `load_book`, `read_book`), `src-tauri/src/shelf/mod.rs` (`BookSummary`), `src-tauri/src/shelf/ops.rs` (`existing`, `existing_dir`, alle `split('/')`-Stellen), `src-tauri/src/shelf/links.rs` (`markdown_pages`), `src-tauri/src/shelf/incident.rs` (`count_open`), `src-tauri/src/search.rs` (`update`), `src-tauri/src/changes.rs` (Zeile ~117), `src-tauri/src/commands.rs` (`scope`, `book_of`)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `BookSummary` bekommt `pub regal_folder: bool` (serde `regalFolder`): `true`, wenn das Buch in einem Regal-Ordner liegt. `regal` ist dann der Ordnername; sonst wie bisher die Markierung aus `buch.json`.
  - `fn existing(root: &Path, id: &str, level: Level) -> Result<PathBuf>` und `fn existing_dir(…, level: Level)` ersetzen die Tiefen-Varianten; Prüfung „ist echtes Buch/Kapitel/Seite“ über `regal::book_of_*`.
  - `load_book(root, "2025/Max")` funktioniert; Kennungen mit mehr als einem `/` vor dem Buch werden abgelehnt.
  - `incident::count_open(book_dir: &Path, book_id: &str, chapters: &[Chapter]) -> usize`: Seitenpfad = `book_dir` + Kennung ohne Buch-Präfix.

- [ ] **Step 1: Tests schreiben** in `ops.rs` (Testmodul) – `everything_works_inside_a_regal`: Regal `2025` mit Buch `Max` anlegen (Ordner + `regal.json` + `buch.json`), dann `create_chapter`, `create_page`, `rename_entry`, `move_page`, `reorder_chapters`, `delete_entry_undoable` + `restore_deleted` mit Kennungen `2025/Max/…`; `scan_shelf` liefert das Buch mit `id == "2025/Max"`, `regal == Some("2025")`, `regal_folder == true`. In `links.rs`: `markdown_pages` findet `2025/Max/01 K/01 S.md`. In `search.rs`: nach `update(root, &["2025/Max/01 K/01 S.md"])` findet `query` den Text der Seite. In `incident.rs`: `count_open` zählt einen offenen Incident in einem Incident-Buch im Regal.
- [ ] **Step 2:** `cargo test` → die neuen Tests schlagen fehl, alle alten laufen.
- [ ] **Step 3:** Umstellen. Jede `split('/')`- und `existing(…, n)`-Stelle aus `grep -rn "split('/')\|existing(root\|existing_dir(" src-tauri/src` über `regal`-Hilfen führen; `commands::book_of` ruft `regal::book_of(root, id)` (bei `None` die Kennung selbst).
- [ ] **Step 4:** `cargo test` → neue und alte Tests grün (bis auf die 2 bekannten).
- [ ] **Step 5:** Commit `Bücher in Regal-Ordnern lesen und bearbeiten`.

### Task 3: Verweise als echte relative Pfade

**Files:**
- Modify: `src-tauri/src/shelf/links.rs` (`href_for`, `rewrite`, `link_targets`, `resolve_link`), `src-tauri/src/commands.rs` (`link_targets`), `src/api/shelf.ts` (`linkTargets`), `src/book/LinkPicker.tsx`, `src/book/PaperEditor.tsx` (Aufruf), `src/runbook/runbook.ts` (`hrefFor`), `src/incident/IncidentBar.tsx` (Aufrufe)
- Test: `src-tauri/src/shelf/links.rs`, `src/runbook/runbook.test.ts`, `src/incident/IncidentRunbooks.test.tsx`

**Interfaces:**
- Produces:
  - Rust `pub fn href_between(from_page: &str, to: &str, is_dir: bool) -> String`: `"../"` × (Teile von `from_page` − 1) + kodiertes `to` (+ `/` bei Ordnern). `href_for` entfällt.
  - `pub fn link_targets(root: &Path, from_page: &str) -> Vec<LinkTarget>`; Befehl `link_targets(from_page: String)`; TS `linkTargets(fromPageId: string)`.
  - `resolve_link` bestimmt Buch und Ebene über `regal::level`/`book_of`.
  - TS `hrefFor(fromPageId: string, toId: string): string` (gleiche Regel).

- [ ] **Step 1: Tests schreiben:**
  - Rust `href_between("2025/Max/01 K/01 S.md", "IT/01 K/02 T.md", false) == "../../../IT/01%20K/02%20T.md"`, `href_between("IT/01 K/02 T.md", "2025/Max/01 K/01 S.md", false) == "../../2025/Max/01%20K/01%20S.md"`, Bücher im selben Regal: `href_between("2025/A/01 K/01 S.md", "2025/B", true) == "../../../2025/B/"`.
  - Rust `links_survive_moving_a_book_into_a_regal`: Seite in `IT` verweist auf `Max/01 K/01 S.md`, Seite in `Max` verweist auf `IT/01 K/02 T.md`; `Max` per `fsutil::rename` nach `2025/Max` verschieben (mit `track_renames`), `after_renames` aufrufen; beide Verweise lösen danach (`resolve`) auf das richtige Ziel auf.
  - Rust: `resolve_link` aus einer Regal-Seite auf ein Kapitel liefert `kind == "chapter"` und `book_id == "IT"`.
  - TS: `hrefFor("2025/Max/01 K/01 S.md", "IT/01 K/03 Shib.md") === "../../../IT/01%20K/03%20Shib.md"`; bestehende Erwartungen in `IncidentRunbooks.test.tsx` bleiben gültig (Incident ohne Regal → `../../`).
- [ ] **Step 2:** `cargo test links` und `npx vitest run src/runbook src/incident` → neue Tests rot.
- [ ] **Step 3:** Umsetzen; `rewrite` schreibt mit `href_between(new_page, &new_target, …)`.
- [ ] **Step 4:** Beide Testläufe grün; `npx tsc --noEmit -p .` ohne Fehler.
- [ ] **Step 5:** Commit `Verweise als relative Pfade, auch aus Regalen heraus`.

### Task 4: Regale anlegen, umbenennen, entfernen, alte Markierungen übernehmen

**Files:**
- Modify: `src-tauri/src/shelf/ops.rs` (`create_book`, `set_regal`, `rename_regal`; neu `remove_regal`, `migrate_regale`), `src-tauri/src/shelf/incident.rs` (`create_book_for_incidents`), `src-tauri/src/changes.rs` (neu `after_renames`), `src-tauri/src/commands.rs` (`create_book`, `create_incident_book`, `set_regal`, `rename_regal`; neu `list_regale`, `remove_regal`, `migrate_regale`; `with_links` ruft `changes::after_renames`), `src-tauri/src/lib.rs`

**Interfaces:**
- Produces (Rust, `ops.rs`):
  - `pub fn create_book(root: &Path, title: &str, regal: Option<&str>) -> Result<BookSummary>`: legt das Regal bei Bedarf an.
  - `pub fn set_regal(root: &Path, book_id: &str, regal: Option<&str>) -> Result<BookSummary>`: verschiebt den Ordner (`fsutil::rename`), Name eindeutig mit `unique_name`; Rückgabe mit neuer Kennung; entfernt eine alte Markierung.
  - `pub fn rename_regal(root: &Path, old: &str, new: &str) -> Result<Vec<BookSummary>>`: Ordner umbenennen, wenn es ihn gibt; Bücher mit gleichnamiger alter Markierung bekommen die neue Markierung (wie bisher).
  - `pub fn remove_regal(root: &Path, name: &str) -> Result<()>`: nur leer (außer `regal.json`); sonst `Invalid`.
  - `pub fn migrate_regale(root: &Path) -> Result<Vec<String>>`: jedes Buch ohne Regal-Ordner, aber mit Markierung, per `set_regal` in den Ordner; liefert die neuen Kennungen.
  - Fehlertexte: „Es gibt schon ein Buch „{name}“ ohne Regal. Ein Regal kann nicht genauso heißen.“ und „Es gibt schon ein Regal „{name}“. Ein Buch kann nicht genauso heißen.“ (Letzteres auch in `create_book` ohne Regal und beim Herausnehmen aus einem Regal); „Das Regal „{name}“ ist nicht leer.“
  - `changes::after_renames(root: &Path, log: &[(PathBuf, PathBuf)])`: Seitenkennungen in `.buchapp/aenderungen` nachziehen (Muster wie `comments::after_renames`).
- Produces (Befehle/TS in `src/api/shelf.ts`): `listRegale(): Promise<string[]>`, `removeRegal(name)`, `migrateRegale(): Promise<string[]>`; `setRegal`/`renameRegal` unverändert in der Signatur. Befehle mit Verschiebung laufen über `with_links` und `guard(&state, &[&book_id])` (Team-Sperren) und indizieren neu.

- [ ] **Step 1: Tests schreiben** (`ops.rs`):
  - `set_regal_moves_the_folder`: Buch `Max` → `set_regal(Some("2025"))` → Ordner `2025/Max` existiert, `2025/regal.json` existiert, Rückgabe `id == "2025/Max"`; `set_regal(None)` holt es zurück nach `Max`.
  - `same_name_in_target_gets_a_number`: `2025/Max` existiert, zweites `Max` hinein → `2025/Max (2)`.
  - `regal_and_book_names_do_not_clash`: Buch `IT` ohne Regal, `set_regal(other, Some("IT"))` → Fehler mit obigem Text, nichts verschoben; Regal `2025` vorhanden, `create_book("2025", None)` → Fehler.
  - `rename_and_remove_regal`: `rename_regal("2025","Jahr 2025")` benennt den Ordner um; `remove_regal` auf nicht leeres Regal → Fehler, auf leeres → Ordner weg.
  - `migrate_turns_labels_into_folders`: zwei Bücher mit Markierung `"Handbücher"`, eins ohne → nach `migrate_regale` liegen die zwei in `Handbücher/`, ihre `buch.json` hat keine `regal`-Markierung mehr, das dritte bleibt oben.
  - `commands.rs`-Test oder Rust-Test für `changes::after_renames`: Eintrag zu `Max/01 K/01 S.md` heißt danach `2025/Max/01 K/01 S.md`.
- [ ] **Step 2:** `cargo test` → neue Tests rot.
- [ ] **Step 3:** Umsetzen; Befehle registrieren.
- [ ] **Step 4:** `cargo test` grün (bis auf bekannte 2); `cargo clippy` → 13 Warnungen.
- [ ] **Step 5:** Commit `Regale als Ordner anlegen, umbenennen, entfernen, übernehmen`.

### Task 5: Privat ↔ Team mit Regal

**Files:**
- Modify: `src-tauri/src/shelf/ops.rs` (`move_book_to_shelf`, `move_page_to_shelf`)

**Interfaces:**
- `move_book_to_shelf(root, book_id, other) -> Result<String>`: Ziel ist `other/<regal>/` (mit `regal.json` angelegt), wenn `regal::regal_of(book_id)` gesetzt ist, sonst `other/`; Rückgabe die neue Kennung (`"2025/Max"`). Der Verlauf wandert über den vorhandenen Aufruf `history::copy_to` mit dieser Kennung.
- `move_page_to_shelf`: Zielkapitel in einem Regal-Buch funktioniert (Bilder in das richtige Buch).

- [ ] **Step 1: Tests:** `moves_keep_their_regal` (Buch `2025/Max` → anderes Regal → `2025/Max` dort, `regal.json` angelegt); `page_into_regal_book_of_other_shelf` (Seite mit Bild landet in `2025/Max/01 K`, Bild in `2025/Max/bilder`).
- [ ] **Step 2:** `cargo test` → rot. **Step 3:** umsetzen. **Step 4:** grün.
- [ ] **Step 5:** Commit `Bücher behalten beim Wechsel Privat/Team ihr Regal`.

### Task 6: Oberfläche

**Files:**
- Create: `src/shelf/ids.ts`, `src/shelf/ids.test.ts`
- Modify: `src/api/types.ts` (`BookSummary.regalFolder?: boolean`), `src/api/shelf.ts`, `src/ui/AppShell.tsx:178`, `src/book/Sidebar.tsx:637,873`, `src/book/BookView.tsx:269,595,619`, `src/shelf/ShelfView.tsx` (Gruppierung, Regal-Menü, Hinweis), `src/ui/recent.ts`
- Test: `src/shelf/ShelfView.test.tsx` (vorhanden, erweitern), `src/ui/recent.test.ts`

**Interfaces:**
- Produces: `bookOfPage(pageId: string): string`, `bookOfChapter(chapterId: string): string` (wie Task 1); `forwardRecent(shelf: string | null, oldBookId: string, newBookId: string): void` in `recent.ts` (Kennungen unter `oldBookId/` umschreiben).
- `groupByRegal(books, regale: string[])` zeigt auch leere Regale (aus `listRegale()`), leere mit „leer“ und Menüpunkt **Regal entfernen**.
- Buchmenü: **In Regal stellen** (vorhandener Dialog) ruft `setRegal` und ersetzt das Buch mit der neuen Kennung, ruft `forwardRecent`; **Aus dem Regal nehmen** für Bücher mit `regalFolder`.
- Hinweis über dem Regal, wenn ein Buch `regal` ohne `regalFolder` hat: „Deine Regale sind bisher nur Markierungen. Sollen sie echte Ordner werden?“ mit Knopf **Regale als Ordner anlegen** (→ `migrateRegale`, dann neu laden) und **Später** (merkt sich das pro Bücherregal in `localStorage`).
- Sidebar: „In anderes Buch verschieben…“ für Seiten über die Kapitelstruktur des Buchs bestimmen, nicht über die Zahl der `/`.

- [ ] **Step 1: Tests:** `ids.test.ts` (Werte wie Task 1); `recent.test.ts` `forwardRecent` schreibt `Max/01 K/01 S.md` zu `2025/Max/01 K/01 S.md` um und lässt andere stehen; `ShelfView.test.tsx`: leeres Regal aus `listRegale` erscheint mit „leer“; „Regale als Ordner anlegen“ erscheint bei Markierungs-Büchern und ruft `migrateRegale`; „Aus dem Regal nehmen“ ruft `setRegal(id, null)`.
- [ ] **Step 2:** `npx vitest run src/shelf src/ui` → neue Tests rot.
- [ ] **Step 3:** Umsetzen.
- [ ] **Step 4:** `npx tsc --noEmit -p .` fehlerfrei; `npx vitest run` → nur die 3 bekannten PDF-Fehlschläge.
- [ ] **Step 5:** Commit `Regale als Ordner in der Oberfläche`.

### Task 7: Anleitung, README, Version, Sichtprüfung, PR

**Files:**
- Modify: `src-tauri/guide/03 Finden und Ordnen/02 Favoriten, Lesezeichen und Regale.md`, `src-tauri/guide/04 Sicherheit und Export/03 Deine Daten.md` (Ordnerbild), `README.md`, Versionsdateien (`package.json`, `package-lock.json` ×2, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` Eintrag `buch-app`) auf 0.12.0

- [ ] **Step 1:** Texte anpassen (Regal = Ordner, Beispielbaum, „Regale als Ordner anlegen“, leere Regale, Explorer-Ordner werden erkannt); Anleitungsseiten mit dem `_fmt`-Testskript normalisieren, danach `cargo test guide` und `npx vitest run src/guide` grün.
- [ ] **Step 2:** Vorschau (`/home/claude/harness`, Mock `list_regale` ergänzen): Bücherregal mit Regal-Ordner, leerem Regal und Migrationshinweis ansehen.
- [ ] **Step 3:** Gesamtlauf: `npx vitest run`, `cargo test`, `cargo clippy` (13).
- [ ] **Step 4:** Commit, Push, PR mit Zusammenfassung, nach „true clean“ squash-mergen.
