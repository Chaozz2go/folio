# Team-Seite (Paket 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Eine Seite „Team“ (nur im Team-Bereich), die zeigt, wer dabei ist, woran gearbeitet wird und was offen ist.

**Architecture:** Neuer Bereich `team` in `ShelfSection`; `src/shelf/TeamPage.tsx` (+ `team-page.css`), von `ShelfView` gezeigt;
Eintrag „Team“ in der Seitenleiste nur im Team-Bereich.

**Spec:** docs/superpowers/specs/2026-12-03-neues-aussehen-design.md (Paket 5)

## Global Constraints
- Keine Profilbilder, kein Online-Status, kein „Mitglied einladen“: Initialen; „bearbeitet gerade“ nur aus echten Sperren.

## Review Focus
- Privat-Bereich: kein Eintrag „Team“; landet man trotzdem dort (alter Zustand), Hinweis statt Daten.
- Keine Mitglieder bekannt (neuer Team-Ordner): nur „Du“.
- Sperren anderer, die abgelaufen sind: nicht als „bearbeitet gerade“.
- Viele Mitglieder: Liste bricht um, keine abgeschnittenen Namen ohne Titel.

## Task 1: Team-Seite
**Files:** `src/state/AppState.tsx`, `src/ui/AppShell.tsx`, `src/shelf/ShelfView.tsx`, `src/shelf/TeamPage.tsx`, `src/shelf/team-page.css`,
Test `src/shelf/TeamPage.test.tsx`, Anpassung `src/ui/AppShell.test.tsx`.

- `TeamPage({ books })`
  - **Mitglieder**: `teamMembers()` + ich; Initialen, Name; „bearbeitet gerade: Seite“ aus `pageLocks()`.
  - Kennzahlen: **Gemeinsame Bücher** (Anzahl, „+N diese Woche“ nach `modified`), **Meine offenen Aufgaben im Team**
    (`myTasks()` mit `area === "team"`, davon fällig/überfällig), **Aktive Incidents** (Incident-Bücher: `openIncidents`).
  - **Gemeinsame Bücher**: zuletzt geändert, höchstens 6, Einband + Seitenzahl; Klick öffnet.
  - **Aktivität im Team**: `activityLog(7)`, höchstens 8, „Name hat ‚Seite‘ geändert/angelegt/gelöscht …“, Initialen, Zeit.
  - **Meine Aufgaben im Team**: höchstens 5, Haken (einmal), Fälligkeit.
  - **Letzte Kommentare**: `teamChanges(7)` mit `kind === "kommentiert"`, höchstens 4.
- Tests: `lists the members with who edits what right now`, `counts books, tasks and incidents`, `shows the activity readable`,
  `ticks off a team task once`, `shows only in the team area`.
