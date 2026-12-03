# Incidents-Übersicht (Paket 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** „Incidents“ in der Seitenleiste zeigt eine Übersicht über alle Incident-Bücher des Bereichs, nur mit echten Zahlen.

**Architecture:** Neues Bauteil `src/incident/IncidentsOverview.tsx` (+ `overview.css`), von `ShelfView` für den Bereich
`incidents` gezeigt (statt der Buchliste). Der Sprung „ein Buch → direkt öffnen“ gilt danach nur noch für Akten.
`NewIncidentDialog` aus `IncidentBoard.tsx` wird exportiert und bekommt bei mehreren Incident-Büchern eine Buchauswahl.

**Spec:** docs/superpowers/specs/2026-12-03-neues-aussehen-design.md (Paket 4)

## Global Constraints
- Keine erfundenen Verläufe (keine Sparklines ohne Daten); keine Reiter Analytics/Berichte.

## Review Focus
- Kein Incident-Buch: Hinweis + „Neues Buch“ (wie bisher).
- Ein Buch nicht lesbar: die anderen bleiben, Hinweis nennt das Buch.
- Priorität leer/ungültig: zählt als „ohne“, sortiert ans Ende.
- Beginn fehlt/ungültig: keine Ausfallzeit, keine Fehlermeldung.
- Seite der Timeline nicht lesbar: Karte sagt das, Rest bleibt.

## Task 1: Übersicht
**Files:** `src/incident/IncidentsOverview.tsx`, `src/incident/overview.css`, `src/incident/IncidentBoard.tsx` (Dialog exportieren, Buchwahl),
`src/shelf/ShelfView.tsx` (Bereich `incidents`), `src/ui/AppShell.tsx` (`KIND_OF` nur noch Akten), Tests `src/incident/IncidentsOverview.test.tsx`, Anpassung AppShell-Test.

- `IncidentsOverview({ books })`: lädt `listIncidents` je Buch.
  - Kennzahlen: **Aktiv** (Phase „untersuchen“, dazu „+N seit 24 h“ nach Beginn), **Beobachten & Nachbereitung**,
    **Behoben (7 Tage)** (Feld `resolved` in den letzten 7 Tagen), **Längste Störung** (ältester Beginn eines aktiven).
  - **Offene Incidents** (Phase ≠ abgeschlossen): Filter Status, Priorität, Suche (Nummer, Titel, Systeme); Spalten Nr.,
    Titel/Systeme, Priorität, Status, Verantwortlich (`lead`), Beginn; Zeile wählt aus; Doppelklick/Enter öffnet.
  - **Timeline** des gewählten: `readPage` → Abschnitt „Zeitlinie“ → letzte 5 sichtbare Einträge (`parseEntry`), „Zum Incident“.
  - **Status** (Ring aus Anteilen je Phase, alle Incidents) und **Nach Priorität** (Balken, offene).
  - **Runbooks**: `listRunbooks()`, zuerst die zu Systemen offener Incidents, höchstens 4; Klick öffnet.
  - „Incident erstellen“: Dialog; bei mehreren Büchern Auswahl; danach Seite öffnen.
- Tests: `counts what is going on from real data`, `filters and searches the open incidents`, `shows the timeline of the chosen one`,
  `lists runbooks for the affected systems first`, `creates an incident in the chosen book`, `keeps the others when one book fails`.
