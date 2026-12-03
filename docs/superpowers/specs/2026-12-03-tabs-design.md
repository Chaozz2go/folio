# Tabs als Option, Tabs über Bücher, Nebeneinander — Konzept (kurz)

## Warum
Tabs gingen bisher bei jeder geöffneten Seite auf („nicht einfach irgendwas aufgehen als Tab“). Gewünscht
(vom Nutzer bestätigt): Tabs nur auf Wunsch, aber über Bücher hinweg — Verweise in ein anderes Buch und
Runbooks aus einem Incident öffnen einen Tab statt wegzuspringen; Tabs wechseln wie im Browser; optional
zwei Tabs nebeneinander (höchstens zwei).

## Ansätze
- **Tabs in der App, nicht im Buch** (gewählt): eine Tab-Leiste oben über allem, jeder Tab = (Buch, Seite).
  Das Buch zeigt nur noch seine Seitenwerkzeuge. Nebeneinander = zwei Buchansichten, jede an einen Tab gebunden.
- Tabs weiter pro Buch, Buchwechsel über Verlauf: kann „zwei Bücher“ und „Runbook neben Incident“ nicht.

## Verhalten
- Öffnen (Kapitelleiste, Verweis im selben Buch, Suche, Blättern, Bücherregal-Klick) → im aktuellen Tab.
- Neuer Tab nur: Strg+Klick oder Mausrad-Klick auf eine Seite in der Kapitelleiste; Rechtsklick auf eine
  Seite → „In neuem Tab öffnen“; Buchmenü im Regal → „In neuem Tab öffnen“; ein Verweis in ein **anderes**
  Buch; ein Runbook aus dem Incident.
- Tab-Leiste: oben unter der Kopfzeile, sichtbar sobald ein Tab offen ist, auch im Bücherregal (zurück zum Buch).
  Beschriftung: Seitentitel (sonst Buchtitel), Farbpunkt des Buchs, Tooltip „Buch › Seite“. × schließt; der
  letzte Tab führt ins Bücherregal. Mausrad-Klick auf einen Tab schließt ihn.
- Nebeneinander: Rechtsklick auf einen Tab → „Nebeneinander anzeigen“ (zeigt ihn rechts neben dem aktiven);
  Knopf „Nebeneinander beenden“. Höchstens zwei. Klick in eine Hälfte macht sie zur aktiven (Tastatur,
  Blättern, Strg+F wirken nur dort).
- Bereichswechsel (Privat/Team) und anderes Regal: Tabs werden geschlossen.

## Dem Bauenden überlassen
Aussehen der Leiste, Breite der Hälften (50/50).
