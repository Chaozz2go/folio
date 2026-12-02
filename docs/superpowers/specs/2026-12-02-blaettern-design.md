# Blättern durchs Buch, ein Anzeige-Tab, Explorer im Buch — Konzept (kurz)

## Warum
Wer ein Kapitel voller Scans durchsieht, hat nach kurzer Zeit zwanzig Tabs offen, und von einem PDF zum
nächsten geht es nur über die Seitenleiste. Gewünscht: durch das Buch gehen „wie durch ein großes Buch“.

## Ansätze
- **A – Seite für Seite blättern** (gewählt, mit Vorladen der Nachbarn): am Ende einer Seite weiterscrollen
  öffnet die nächste, oben weiterscrollen die vorige. Immer nur eine Seite offen; Editor, Sperren, Verlauf
  bleiben unverändert.
- B – das ganze Buch als eine lange Rolle: fließender, aber Editor, Sperren, Suche und „Weiterlesen“ müssten
  umgebaut werden. Verworfen zugunsten von A + Vorladen (Vorschlag des Nutzers).
- Nur PDFs blättern: verworfen — der Nutzer will genau der Reihenfolge folgen, Textseiten eingeschlossen.

## Verhalten
- Reihenfolge = Seitenleiste (alle Seiten aller Kapitel, Text, PDF, Dateien).
- Unten angekommen und weiter scrollen (Mausrad/Touchpad): eine schmale Leiste „Weiter: <Titel>“ füllt sich;
  voll → nächste Seite, oben beginnend. Oben entsprechend „Zurück: <Titel>“ → vorige Seite, an ihrem Ende.
  Kurzes Anstoßen reicht nicht (Schwelle), Pause setzt zurück. Bild↓/Leertaste am Ende bzw. Bild↑ am Anfang
  blättern direkt.
- Beim Bearbeiten ist Blättern aus. Erste/letzte Seite des Buchs: nichts.
- Vorladen: Seite davor und danach liegen bereit (Text gelesen, PDF geöffnet und erste Seite vorbereitet).
  Es werden höchstens diese Nachbarn gehalten; ändert sich das Buch auf der Platte, wird verworfen.
- Tabs: Blättern tauscht den Inhalt des aktuellen Tabs. Ein PDF bzw. eine Datei aus der Seitenleiste nutzt
  einen schon offenen PDF- bzw. Datei-Tab mit. Textseiten bekommen weiter eigene Tabs.
- Explorer: Buchmenü „Im Explorer öffnen“ (Buchordner); Kontextmenü einer Seite/eines Kapitels und
  „Weitere Aktionen“ der Seite: „Im Explorer zeigen“.

## Dem Bauenden überlassen
Schwelle (≈ 240 px Scrollweg), Aussehen der Leiste, Cache-Aufbau.
