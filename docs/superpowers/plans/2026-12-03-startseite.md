# Startseite (Paket 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Eine Startseite als Einstieg, die nur echte Daten zeigt.

**Architecture:** Neuer Bereich `home` in `ShelfSection`, Startansicht der App. `ShelfView` rendert für `home`
das neue Bauteil `src/shelf/HomePage.tsx` (Karten), damit „Neues Buch“ den vorhandenen Dialog nutzt.

**Spec:** docs/superpowers/specs/2026-12-03-neues-aussehen-design.md (Paket 2)

## Global Constraints
- Keine Prozentangaben, keine Profilbilder (Initialen). Leere Karten verschwinden statt leerer Rahmen.

## Review Focus
- Leeres Regal (keine Bücher, keine Aufgaben): Begrüßung + „Neues Buch“, keine leeren Karten.
- Kein Incident-Buch: Karte „Aktive Incidents“ fehlt; ein Incident-Buch nicht lesbar: übrige bleiben.
- Seite aus „Weiterlesen“ gelöscht: Klick öffnet das Buch (BookView fällt auf die erste Seite zurück).
- Bereichswechsel Privat/Team: Karten laden neu.
- Viele Einträge: jede Karte zeigt höchstens 3–5, „Alle anzeigen“ führt weiter.

## Task 1: Startseite (alles in einem Schritt, eng verzahnt)
**Files:** `src/state/AppState.tsx` (`"home"`, Startansicht), `src/ui/AppShell.tsx` (Eintrag „Startseite“ oben,
„Zuletzt bearbeitet“ raus), `src/shelf/ShelfView.tsx` (`home` → HomePage, `onNewBook`), `src/shelf/HomePage.tsx`,
`src/shelf/home.css`, Tests `src/shelf/HomePage.test.tsx`, Anpassungen bestehender Tests.

- `HomePage({ books, shelfPath, area, userName, onNewBook })`
  - Begrüßung nach Uhrzeit (bis 11 „Guten Morgen“, bis 18 „Guten Tag“, sonst „Guten Abend“) + Vorname.
  - **Weiterlesen**: `recentPages(shelfPath)`, je Buch die jüngste, höchstens 3; Klick `openBook(bookId, pageId)`.
  - **Zuletzt bearbeitet**: `activityLog(7)`, eigene Einträge mit Aktion „geändert“/„angelegt“ auf `.md`-Seiten,
    je Seite einmal, höchstens 5; Brotkrumen aus dem Pfad; „Alle anzeigen“ → Bereich `recent`.
  - **Meine Aufgaben**: `myTasks()`, sortiert spät/heute/bald, höchstens 4, Haken erledigt (`completeTask`, `TASKS_CHANGED`);
    „Alle anzeigen“ → `tasks`.
  - **Aktive Incidents**: alle Bücher `kind === "incident"`, `listIncidents`, Status ≠ „abgeschlossen“, nach Priorität
    und Beginn, höchstens 4, „seit …“; „Alle Incidents“ → `incidents`.
  - **Team-Aktivität** (nur Team-Bereich): `teamChanges(7)`, höchstens 4, Initialen.
  - **Meine Bücher**: Favoriten zuerst, dann zuletzt geändert, höchstens 7 kleine Einbände + Kachel „Buch anlegen“.
- Tests: `greets by time of day and name`, `continues reading one page per book`, `lists my own last edits`,
  `ticks off a task`, `shows open incidents of all incident books, worst first`, `hides empty cards on a new shelf`,
  `shows team activity only in the team area`.
