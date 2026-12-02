# Blättern Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Seite-für-Seite-Blättern in Leisten-Reihenfolge mit vorgeladenen Nachbarn, ein Anzeige-Tab für PDFs/Dateien, Explorer im Buch.
**Architecture:** Reine Funktionen (`flip.ts`) für Nachbarn und Tab-Regeln; ein Hook für das Überscrollen; ein kleiner Cache (`pageCache.ts`) den PaperEditor und PdfView nutzen; BookView verdrahtet.
**Tech Stack:** React 19, TS, Vitest/jsdom, pdfjs, tauri-plugin-opener.
**Spec:** docs/superpowers/specs/2026-12-02-blaettern-design.md

## Global Constraints
- Texte deutsch; Leiste „Weiter: <Titel>“ / „Zurück: <Titel>“; Menüs „Im Explorer öffnen“ / „Im Explorer zeigen“.
- Kein Blättern beim Bearbeiten.

## Review Focus
1. Schnelles Mausrad am Ende einer kurzen Seite (Seite passt ganz ins Fenster) → blättert erst nach der Schwelle, nicht sofort.
2. Seite ändert sich auf der Platte zwischen Vorladen und Öffnen → frischer Inhalt, kein alter.
3. Vorgeladenes PDF wird verdrängt, während es angezeigt wird → kein zerstörtes Dokument im Bild.
4. Zurückblättern landet am Ende, auch wenn PDF-Seiten erst später gezeichnet werden.
5. Einziger Tab ist PDF, nächstes PDF aus der Leiste → ersetzt, Tab-Zahl bleibt 1.

### Task 1: flip.ts (neighbors, nextTabs)
- `neighbors(pages: Page[], id: string): { prev: Page | null; next: Page | null }`
- `nextTabs(tabs: string[], pages: Page[], openId: string, replaceId: string | null): string[]` — replaceId ersetzt an dessen Stelle; sonst PDF/Datei ersetzt einen offenen Tab gleicher Art; sonst anhängen; schon offen → unverändert.
- Tests: Reihenfolge über Kapitel; Rand null; Ersetzen beim Blättern; PDF ersetzt PDF-Tab, Text hängt an.

### Task 2: useFlip-Hook + FlipBar
- `useFlip(box: RefObject<HTMLElement>, opts: { enabled: boolean; prev: Page|null; next: Page|null; onFlip(dir: "next"|"prev"): void }): { dir: "next"|"prev"|null; progress: number }`
- Wheel am Rand sammelt deltaY bis 240; 600 ms Pause → 0; Scroll weg vom Rand → 0; Tasten PageDown/Space am Ende, PageUp am Anfang → sofort.
- Tests: unter Schwelle kein Flip; über Schwelle ein Flip; nicht am Rand kein Flip; disabled kein Flip; Taste.

### Task 3: pageCache.ts + Nutzung
- `prefetch(id, kind)`, `takeText(id): Promise<string>` (einmalig, sonst readPage), `pdfDoc(id): { doc: Promise<PDFDocumentProxy>; release(): void }` mit Referenzzählung, `keep(ids)`, `forgetAll()`.
- PaperEditor nutzt takeText für die erste Ladung; PdfView nutzt pdfDoc.
- Tests: vorgeladener Text einmal geliefert, danach frisch; verdrängtes PDF in Benutzung wird erst nach release zerstört.

### Task 4: BookView-Verdrahtung, Ankunft am Ende, Explorer
- Tabs über nextTabs; Flip → openBook mit replace; Ankunft „Ende“ scrollt nach unten, solange Inhalt wächst (≤ 2 s, bis Nutzer scrollt).
- Explorer: Sidebar-Buchmenü, Seiten-/Kapitel-Kontextmenü, TabBar „Weitere Aktionen“.
- Tests: BookView blättert zur nächsten Seite und ersetzt den Tab; Menüeinträge rufen revealItemInDir mit dem Pfad.
- Anleitung + README, Version 0.14.0.
