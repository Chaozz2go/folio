# Eingangsstempel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eingangsstempel fest in Akten-PDFs schreiben, mit aufbewahrtem Original zum Ändern/Entfernen.

**Architecture:** Rust-Modul `stamp.rs` verwaltet Original + `stempel.json` unter `.buchapp/stempel/<page id>/` und schreibt die PDF atomar. Das Zeichnen passiert im Frontend mit pdf-lib (`src/akte/stamp.ts`). PdfView bekommt einen Stempel-Modus; BookView schaltet ihn nur für Akten frei.

**Tech Stack:** Tauri 2 / Rust, React 19 + TS, pdf-lib 1.17, Vitest.

**Spec:** docs/superpowers/specs/2026-12-05-eingangsstempel-design.md

## Global Constraints
- PDF-Original wird vor dem ersten Stempel aufbewahrt und nie überschrieben.
- UI-Texte deutsch: „Eingangsstempel“, „EINGEGANGEN“, „Stempeln“, „Speichern“, „Woanders hinsetzen“, „Entfernen“.
- Datum im Stempel TT.MM.JJJJ; gespeichert als `YYYY-MM-DD`.

## Review Focus
1. Seite wird umbenannt/umsortiert (Akte sortiert) → Original und Stempel ziehen mit (`after_renames`-Test).
2. Seite mit /Rotate 90 → Stempel an der geklickten Stelle, aufrecht (Test der Koordinatenumrechnung).
3. Name mit Zeichen außerhalb WinAnsi (z. B. „Łukasz“) → kein Absturz, Zeichen ersetzt (Test).
4. Zweimal stempeln → Original bleibt das ungestempelte (Rust-Test).
5. Verschlüsselte PDF → Fehlermeldung, Datei unverändert.

---

### Task 1: Backend `stamp.rs`
**Files:** Create `src-tauri/src/stamp.rs`; Modify `src-tauri/src/lib.rs`, `src-tauri/src/commands.rs` (Commands + `after_renames` neben `comments::after_renames`).

**Produces:**
- `pub struct Stamp { page: u32, x: f64, y: f64, date: String, name: String }` (camelCase serde)
- `info(root, page_id) -> Result<Option<Stamp>>`, `original(root, page_id) -> Result<Vec<u8>>` (Original falls vorhanden, sonst aktuelle Datei), `save(root, page_id, bytes, stamp) -> Result<()>` (nur `.pdf`-Seiten, Bytes beginnen mit `%PDF`, x/y in 0..1, Datum `YYYY-MM-DD`), `remove(root, page_id) -> Result<()>`, `after_renames(root, log)`.
- Commands: `stamp_info(pageId)`, `stamp_original(pageId)` (Raw-Response), `save_stamped` (Raw-Body, Header `x-page-id`, `x-stamp` JSON), `remove_stamp(pageId)`.

- [ ] Tests: `stamping_twice_keeps_the_first_original`, `removing_puts_the_original_back`, `the_stamp_follows_a_renamed_page`, `rejects_what_is_not_a_pdf`.
- [ ] Implement, `cargo test --lib stamp`, clippy bleibt bei 16 Warnungen, Commit.

### Task 2: Zeichnen `src/akte/stamp.ts`
**Produces:**
- `interface StampInfo { page: number; x: number; y: number; date: string; name: string }`
- `pdfPoint(u, v, box: {x,y,width,height}, rotation) -> { x, y, angle }` (Anzeige-Koordinaten → PDF-Punkt, Winkel = Rotation + 8°)
- `drawStamp(bytes: Uint8Array, s: StampInfo) -> Promise<Uint8Array>`; wirft `Error("Diese PDF ist geschützt …")` bei Verschlüsselung.
- `stampDate("2026-12-05") === "05.12.2026"`; `winAnsi(name)` ersetzt nicht darstellbare Zeichen.
- API in `src/api/shelf.ts`: `stampInfo`, `stampOriginal`, `saveStamped`, `removeStamp`.

- [ ] Tests: pdfPoint für 0/90/180/270; drawStamp auf einer mit pdf-lib erzeugten Seite → Inhalt wächst, Seitenzahl gleich, Text „EINGEGANGEN“ im Stream; Name „Łukasz“ wirft nicht; verschlüsselt → Fehler.
- [ ] Implement, `npx vitest run src/akte/stamp.test.ts`, Commit.

### Task 3: UI
**Files:** `src/pdf/PdfView.tsx` (Prop `stamp?: { userName: string }`; Button, Platzier-Modus, Dialog `src/akte/StampDialog.tsx`, Neuladen nach Speichern via `forget([pageId])` + Reload-Zähler), `src/book/BookView.tsx` (nur bei `kind === "akte"`), CSS, Anleitung `05 Zusammenarbeit/04 Akten.md`, Release Notes.
- [ ] Tests (PdfView.test): Button nur mit `stamp`; Platzieren → Dialog mit heutigem Datum; Stempeln ruft `saveStamped` mit Position; vorhandener Stempel → Entfernen ruft `removeStamp`.
- [ ] Harness prüfen, volle Suite, Commit, Merge nach main, Push.
