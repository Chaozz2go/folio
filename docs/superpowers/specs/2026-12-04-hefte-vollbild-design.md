# Hefte-Buch und Vollbild – Konzept

## Worum es geht

Chris möchte seine Zeitschriften-PDFs (z. B. alle heise-Hefte: c't, iX, Make) in Folio lesen:
einen Stapel PDFs per Drag & Drop in ein Buch werfen, die Hefte als Titelbilder sehen, eins
anklicken und lesen. Dazu soll jedes Buch, egal welcher Art, im echten Vollbild lesbar sein.

## Ziele

- Neue Buchart **„Hefte“**, aufgebaut auf normalen Büchern (Ansatz A, von Chris gewählt).
- **Vollbild** für jedes Buch und jede Seitenart.
- Ein Buch lässt sich **aus den Sicherungen herausnehmen**. Bei Heft-Büchern ist das von Haus aus so,
  weil Hefte schnell mehrere GB groß werden.

## Nicht-Ziele

- EPUB nicht im ersten Teil; es kommt als zweiter Teil (Abschnitt 4).
- Kein Verweis auf einen fremden Ordner: Hefte werden ins Regal kopiert (Chris' Entscheidung).
- Keine Doppelseitenansicht, kein eigener PDF-Leser: der vorhandene PDF-Viewer bleibt.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Das Öffnen eines Heft-Buchs mit 200 Heften dauert spürbar lange oder friert ein.
- Sicherungen schleppen trotzdem Gigabytes mit, oder „nur bei Änderungen“ schlägt bei jedem
  neuen Heft an, obwohl das Buch ausgenommen ist.
- Der Import eines großen Stapels blockiert die App ohne Fortschritt.

## Ansätze

- **A) Buchart „Hefte“ auf normalen Büchern – gewählt.** Jedes PDF ist eine PDF-Seite, jedes Jahr
  ein Kapitel. Suche, Lesezeichen, Verlinken, Papierkorb, nebeneinander lesen und Team-Ordner
  funktionieren ohne Zusatzaufwand.
- B) Eigener Bereich „Hefte“ wie das Logbuch: mehr Gestaltungsfreiheit, aber Suche, Lesezeichen,
  Verlinken und Papierkorb müssten neu gebaut werden. Verworfen.

## Wie es wird

### 1. Vollbild (alle Bücher)

- Taste **F11** in einem offenen Buch oder „…“-Menü → **Vollbild**.
- Das Fenster geht in echtes Vollbild (Tauri `setFullscreen`). Gleichzeitig ist der Fokusmodus an:
  kein Kapitelbaum, keine Seitenleiste, keine Navigation von Folio. Nur die Seite plus eine dezente
  Leiste, die bei Mausbewegung oben einblendet (Titel, ← →, „Vollbild beenden“).
- **Esc** oder F11 beendet das Vollbild. Verlässt der Benutzer das Buch, endet es ebenfalls.
- **Blättern:**
  - Bei PDF-Seiten springen ←/→ und Bild auf/ab um eine PDF-Seite.
  - Am Ende des PDFs geht es weiter zur nächsten Seite im Buch, bei Heften also zum nächsten Heft.
  - Bei Text-Seiten scrollen Bild auf/ab wie gewohnt. ←/→ wechseln zur vorigen/nächsten Seite,
    außer im Bearbeiten-Modus (dort bleiben die Pfeiltasten im Editor).
- Funktioniert in jeder Buchart (normal, Akte, Incident, Logbuch, Hefte) und im Lesemodus.

### 2. Buchart „Hefte“

- Anlegen über „Neues Buch“ → Art **Hefte**, im Privat- wie im Team-Bereich.
  Eigener Farbton und Symbol; Untertitel „Zeitschriften und PDF-Hefte“.
- **Aufbau:**
  - Ein Kapitel pro Jahr, Jahre absteigend (neueste oben).
  - Jede Seite ist ein Heft-PDF, innerhalb des Jahres nach Ausgabe aufsteigend.
  - Ohne erkennbares Jahr landet ein Heft im Kapitel **„Ohne Jahr“**.
- **Startansicht** beim Öffnen: ein Regal aus **Titelbildern** (erste PDF-Seite), nach Jahr
  gruppiert, mit dem Seitentitel darunter. Ein Klick öffnet das Heft. Kapitelbaum und normale
  Seitenansicht bleiben erreichbar.
- **Titelbilder:**
  - Werden einmal erzeugt (erste Seite per pdf.js, ca. 300 px breit, JPEG) und im Buchordner unter
    `.titelbilder/<seitenname>.jpg` abgelegt, damit das Team sie teilt.
  - Fehlt eines, wird es erzeugt, wenn die Karte sichtbar wird (lazy), nicht alle auf einmal.
  - Ist ein PDF neuer als sein Titelbild, wird das Bild neu erzeugt.
- **Drag & Drop:**
  - PDFs auf das Titelbild-Regal (oder auf das Buch) ziehen, auch viele auf einmal.
  - Folio kopiert sie als PDF-Seiten ins passende Jahres-Kapitel und legt fehlende Kapitel an.
  - Ein Fortschritt zeigt „12 von 40 Heften“.
  - Andere Dateien als PDF werden übersprungen und am Ende genannt („2 übersprungen: keine PDF“).
  - Gibt es schon eine Seite gleichen Namens im Buch, wird das Heft übersprungen und genannt.
  - Daneben gibt es „Hefte hinzufügen …“ mit einem Datei-Dialog (Mehrfachauswahl).
- **Jahr aus dem Dateinamen:**
  - Zuerst wird eine vierstellige Jahreszahl 1980–2099 gesucht (`c't 2025-03.pdf`, `iX_2024_05.pdf`).
  - Sonst das heise-Muster `NN.MM` / `NN_MM` / `NN-MM`, mit NN als Jahr 20NN und MM als Ausgabe
    (`ct.25.03.pdf` → 2025, Ausgabe 3).
  - Sonst „Ohne Jahr“.
  - Die Ausgabe ist die Zahl nach dem Jahr. Ohne Ausgabe wird nach Name sortiert.
- **Seitentitel** = Dateiname ohne `.pdf`.
  Seiten lassen sich danach wie jede Seite umbenennen und verschieben.
- **Lesestand:**
  - Folio merkt sich je Heft die zuletzt gelesene PDF-Seite, pro Benutzer und lokal
    (nicht im Buch, sonst würden Team-Leser sich gegenseitig verstellen).
  - Beim Öffnen springt das Heft dorthin.
  - Auf dem Titelbild zeigt ein dünner Balken den Fortschritt.
- Suche: die vorhandene Volltext-Erkennung für PDFs (Text im Hintergrund auslesen) gilt auch hier.

### 3. Aus Sicherungen herausnehmen (alle Bücher)

- Schalter **„In Sicherungen aufnehmen“** im Buch („…“-Menü → Buch-Einstellungen bzw. dort, wo
  Farbe/Symbol eingestellt werden).
- Gespeichert in `buch.json` als `"sicherung": false`. Fehlt der Schlüssel, wird das Buch gesichert.
  Heft-Bücher bekommen beim Anlegen `false`.
- Ausgenommene Bücher fehlen in der Sicherung **und** im Fingerabdruck (`state_of`): neue Hefte lösen
  keine Sicherung aus.
- Im Team-Ordner gilt die Einstellung für alle, weil sie im Buch steht.
- Wiederherstellen einer Sicherung lässt ausgenommene Bücher im Regal unangetastet, statt sie zu löschen.
- In Einstellungen → Sicherungen steht ein Hinweis: „Nicht gesichert: Hefte (3,4 GB)“.

### 4. EPUB (zweiter Teil, nach 1–3)

Chris hat EPUB nachträglich doch gewünscht, als zweiten Schritt nach dem PDF-Teil.

- Neue Seitenart **EPUB** neben Text, PDF und Bild. Eine `.epub` wird wie ein PDF als Seite ins Buch
  kopiert: im Hefte-Buch per Drag & Drop (gleiche Jahr-Erkennung) und in jedem Buch über die
  vorhandenen Import-Wege.
- **Leser:** foliate-js (npm `foliate-js`), Fließtext mit
  - Blättern (←/→, Bild auf/ab, Klick an den Rand),
  - Schriftgröße (A−/A+), Inhaltsverzeichnis zum Springen
  - und Fortschritt in Prozent.
  Funktioniert im Vollbild wie PDFs, am Ende geht es zur nächsten Seite.
- **Sicherheit:** Skripte im EPUB laufen nie. Inhalte werden in einem abgeschotteten Rahmen ohne
  Skriptrechte angezeigt; Links nach außen öffnen im Browser, nicht in Folio.
- **Titelbild:** das im EPUB mitgelieferte Cover. Fehlt es, gibt es eine Karte mit dem Titel.
  Es wird genauso unter `.titelbilder/` abgelegt.
- **Lesestand:** als Stelle im Text (CFI), lokal pro Benutzer wie beim PDF. Der Balken auf dem
  Titelbild zeigt den Prozent-Fortschritt.
- **Suche:** Der Text des EPUBs wird im Hintergrund ausgelesen und wie PDF-Text in die Volltextsuche
  aufgenommen. Ein Treffer öffnet das EPUB (ohne genaue Stelle markieren zu müssen).
- Papierkorb, Verschieben, Umbenennen, Lesezeichen und Sicherungs-Schalter gelten wie für PDF-Seiten.

## Rahmen

- Tauri 2, React 19, vorhandener `PdfView` (pdf.js), vorhandener PDF-Import (`import_pdf`, `import_files`).
- Tests wie gewohnt: Vitest für die Oberfläche, Rust-Tests für Ablage, Jahr-Erkennung, Sicherung.
- Windows ist das Hauptziel; Vollbild muss dort sauber zurückschalten (auch beim Schließen).
- Anleitung bekommt eine Seite „Hefte“ und einen Absatz zum Vollbild.

## Dem Umsetzer überlassen

- Genaue Gestaltung des Titelbild-Regals (Kartengröße, Hover), solange es zum restlichen Folio passt.
- Wie die Startansicht technisch eingehängt wird (eigene Ansicht in BookView o. ä.).
- Ob die Sortierung über Dateinamen-Präfixe oder die vorhandene Reihenfolge-Ablage läuft.

## Von mir entschieden (Chris kann widersprechen)

- Titelbilder liegen im Buchordner (Team teilt sie), der Lesestand liegt lokal pro Benutzer.
- „Ohne Jahr“ als Kapitel für nicht erkennbare Dateinamen.
- Doppelte Dateinamen werden übersprungen statt umbenannt.
- Der Sicherungs-Schalter gilt für jedes Buch, nicht nur für Hefte.
- Restore löscht ausgenommene Bücher nicht.
