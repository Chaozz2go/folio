# Erste Seite und Verweise – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New books start with an editable page. Pages can reference books, chapters and pages; these references survive renames, and each page lists who references it.

**Architecture:**
- The Rust module `shelf/links.rs` owns the link logic: finding, resolving, building `href`s, rewriting and backlinks.
- Renames are logged thread-locally in `fsutil` and composed into an id map. Structural commands rewrite links and emit `shelf-changed` for the pages they rewrote.
- The frontend adds a link picker (`[[` or the toolbar), Ctrl+click navigation and a backlinks list.

**Tech Stack:** Tauri 2 / Rust, React 19 + TipTap 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-erste-seite-und-verweise-design.md`

## Global Constraints
- The `href` format is `../../<id-segments percent-encoded>`. Book and chapter links end with `/`.
- Only these characters are encoded: space `%()<>[]#?\` and control characters. Umlauts stay literal.
- Rewriting changes only link destinations whose target id changed. Every other byte of the file stays as it was.
- Links in fenced code blocks and in inline code are never touched.
- Rewritten pages are written atomically, re-indexed, and emitted via `shelf-changed`. They are NOT marked as own writes.
- UI copy is in German: „Verweis“, „Wird erwähnt in“, „Verweis-Ziel gibt es nicht mehr.“

## Review Focus
- Renaming a chapter must update links to pages inside it, as a prefix match.
- When renumbering widens prefixes (9 → 10 entries, `1 ` becomes `01 `), all links must still resolve.
- A link with an anchor `#x` or a title `"t"` must keep it.
- If the open page links to a sibling page that gets renamed, the editor must reload the rewritten file and must not save the old link back.
- `<...>` destinations and destinations written by the user (`../01 K/x.md`) must resolve too.

---

### Task 1: First page for new books
**Files:**
- `src-tauri/src/shelf/ops.rs` (`create_book`)
- `src-tauri/src/shelf/mod.rs` (`BookSummary` or the return type)
- `src/shelf/ShelfView.tsx`
- Tests

**Steps:**
- [ ] `create_book` additionally creates the chapter „Kapitel 1“ and the empty page „Seite 1“. The result carries `first_page_id: Option<String>`. Test: the new book has 1 chapter with 1 md page whose content is empty.
- [ ] ShelfView: after creating a book, call `openBook(created.id, created.firstPageId)`. Test that `openBook` gets the page id.
- [ ] PaperEditor already focuses on open? If not, autofocus when the page is empty.

### Task 2: links.rs core
**Interfaces:**
- `pub fn href_for(id: &str, is_dir: bool) -> String`
- `pub fn resolve(page_id: &str, dest: &str) -> Option<String>`: the shelf id; `None` for external links and for paths outside the shelf.
- `pub fn find_links(md: &str) -> Vec<(Range<usize>, String)>`: the byte range of each destination, skipping code.
- `pub fn rewrite(md: &str, page_id: &str, map: &dyn Fn(&str) -> Option<String>) -> Option<String>`

**Tests:**
- `href_for("Mein Buch/01 K/02 S.md", false) == "../../Mein%20Buch/01%20K/02%20S.md"`
- resolve handles `../../`, `../`, `<…>`, `%20`, `#anchor` and `?query`.
- Code is skipped.
- rewrite keeps the anchor and the title.
- rewrite returns `None` when nothing changed.

### Task 3: Rename tracking + rewrite in commands
**Interfaces:**
- `fsutil::rename(from, to)`: logs to a thread-local list.
- `fsutil::track_renames(f) -> (T, Vec<(PathBuf, PathBuf)>)`
- `links::id_map(root, &log) -> Vec<(String, String)>`: composes chains and drops identity entries and placeholder or temp names.
- `links::rewrite_shelf(root, &map) -> Vec<String>`: the rewritten page ids.

**Tests:**
- Renumbering 9 → 10 entries keeps every link valid.
- Renaming a chapter rewrites links to its pages in other books.
- A rename that is rolled back yields an empty map.

**Commands:** `update_book`, `create_chapter`, `create_page`, `rename_entry`, `reorder_chapters`, `move_page` and `delete_entry` wrap their op. Afterwards they rewrite links, reindex and emit `shelf-changed`. `delete_entry` is included because it renumbers.

### Task 4: Commands `link_targets`, `resolve_link`, `backlinks`
**Interfaces:**
- `LinkTarget {kind: "book"|"chapter"|"page", id, label (Buch › Kapitel › Seite), href}`
- `ResolvedLink {kind, book_id, page_id: Option<String>}`: for a book or chapter, the first page.
- `Backlink {page_id, book_id, label}`

**Test:** backlinks counts links to the page, its chapter and its book, and excludes the page itself.

### Task 5: Frontend
**Files:**
- `src/api/shelf.ts`, `src/api/types.ts`
- `src/book/LinkPicker.tsx`
- `src/book/PaperEditor.tsx`
- `src/book/Toolbar.tsx`
- `src/book/Backlinks.tsx`
- `src/book/BookView.tsx`

**Behaviour:**
- `[[` deletes both brackets and opens the picker. Ctrl+click on a link resolves it and opens the target.
- The picker filters by label and supports arrows, Enter and Esc. It inserts a link mark, then unsets the stored mark.
- Backlinks appear under the paper for both md and pdf pages and reload on page change and on `shelf-changed`.

**Tests:**
- `[[` opens the picker; picking inserts `[Titel](href)` into the saved markdown.
- Ctrl+click calls `openBook` with the resolved page.
- Backlinks renders its entries, and clicking one opens it.
- The markdown roundtrip of a link with `%20` is unchanged.

### Task 6: Verify + release
- [ ] Run `npm test`, `npx tsc --noEmit`, `cargo test` and `npx tauri build`.
- [ ] Do a CDP run in the portable test folder.
- [ ] Refresh the release zip and installer, then commit.
