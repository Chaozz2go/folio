# Grundgerüst (Paket 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Einheitliche Seitenleiste und Kopfzeile nach den Mockups, mit Sprüngen zu Incident- und Akten-Büchern,
Favoritenliste, Glocke und Hilfe.

**Architecture:** Alles im bestehenden `AppShell` (Seitenleiste, Kopfzeile) plus zwei neue Bereiche
(`incidents`, `akten`) in `ShelfSection`, die `ShelfView` als nach Buchart gefilterte Bibliothek zeigt.
Glocke als eigenes Bauteil `src/ui/Bell.tsx`.

**Tech Stack:** React 19, TypeScript, lucide-react, Vitest/jsdom.

**Spec:** docs/superpowers/specs/2026-12-03-neues-aussehen-design.md (Paket 1)

## Global Constraints
- Deutsch in der Oberfläche; bestehende Bedienwege (Strg+K, Strg+Alt+N, Bereichswechsel über requestLeave) bleiben.
- Nichts außer Paket 1; „Zuletzt bearbeitet“ bleibt in der Seitenleiste bis zur Startseite (Paket 2).

## Review Focus
- Kein Incident- bzw. Akten-Buch: Hinweis statt leerer Seite.
- Ein Buch dieser Art: direkt öffnen, über requestLeave (offene Seite speichert erst).
- Favoritenliste bei vielen Favoriten: scrollt, verdrängt Einstellungen nicht.
- Eingeklappte Seitenleiste: Favoritenliste verschwindet, Symbole bleiben.
- Glocke ohne Einträge: kein Punkt, Liste sagt „Nichts Neues“.

---

### Task 1: Seitenleiste neu
**Files:** `src/ui/AppShell.tsx`, `src/ui/shell.css`, `src/state/AppState.tsx` (ShelfSection + "incidents" | "akten"),
`src/shelf/ShelfView.tsx` (Bereiche incidents/akten: Kopf, Liste gefiltert nach `kind`, leerer Hinweis), Test `src/ui/AppShell.test.tsx`, `src/shelf/ShelfView.test.tsx`.

- Reihenfolge oben: Bücherregal, Meine Aufgaben, Incidents, Akten, Zuletzt bearbeitet. Unten: Favoriten
  (Kopfzeile = Bereich Favoriten, Pfeil klappt die Liste der Favoriten-Bücher, gemerkt in `folio.favOpen`),
  Vorlagen, Einstellungen. „Backups“ raus (Glocke/Einstellungen).
- Klick Incidents/Akten: `requestLeave` → `scanShelf()` → Bücher mit `kind === "incident"` bzw. `"akte"`;
  genau eins → `openBook(id)`, sonst `openShelf("incidents" | "akten")`.
- Logo: Lucide `Leaf` grün.
- Tests: `jumps straight into the only incident book`, `lists several akten books`, `lists favourite books and opens one`,
  `hides the favourites list when folded`; ShelfView: `shows only books of the kind and says when there is none`.

### Task 2: Kopfzeile, Glocke, Hilfe
**Files:** `src/ui/Bell.tsx` (neu), `src/ui/AppShell.tsx`, `src/ui/shell.css`, Test `src/ui/Bell.test.tsx`, `src/ui/AppShell.test.tsx`.

- `Bell({ mentions: MyMention[], urgent: number, backup: string | null, onMention(m), onTasks(), onBackups() })`:
  Knopf „Benachrichtigungen“ mit Punkt bei Einträgen; Liste (Popover) mit ungesehenen Erwähnungen
  („Name: Auszug“, Seite), „N Aufgaben fällig oder überfällig“, Backup-Hinweis; leer „Nichts Neues“; schließt bei Klick außerhalb/Esc.
- Hilfe-Knopf „Hilfe“: Buch mit Titel „Willkommen bei Folio“ öffnen, sonst `createGuideBook()` und öffnen.
- Schnellnotiz-Knopf heißt „Schnellnotiz“.
- Tests: `shows what is new and goes there`, `says nothing new`, `opens the guide book or creates it`.

### Task 3: Look
**Files:** `src/ui/shell.css`, `src/shelf/shelf.css`.
- Seitenüberschriften (`.lib-header h1`) in `var(--page-font)`, größer; aktive Navigation grün getönt; Kopfzeile ohne Rahmenwirrwarr.
- Prüfung: Vorschau-Screenshot hell und dunkel.
