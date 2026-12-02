# Akten (BAföG-Akten)

Stand: 02.12.2026 · Schritt 2 von 2 (Schritt 1: Regale als Ordner, ist in main)

## Worum es geht

BAföG-Akten werden digitalisiert. Pro Person gibt es eine Akte mit PDFs (aus Scanner, Mail usw., beliebig benannt).
Jemand sieht jede Datei durch und ordnet sie einer Dokumentart zu („Erstantrag“, „Einkommensnachweis“ …). Die
Reihenfolge der Dokumentarten ist für alle Akten gleich. **Zweck: Die Akte wird in genau dieser Reihenfolge gedruckt.**
In der Testphase soll sich die Liste der Dokumentarten (Nummer, Bezeichnung, Reihenfolge) leicht ändern lassen.

Die Akten liegen im Team-Bereich auf dem Netzlaufwerk, ein Regal pro Jahr.

## Ziele

- Neue Buchart **Akte**. Beim Öffnen zeigt sie „Noch zuzuordnen“ mit Vorschau und Auswahlfeld, darunter die sortierte
  Akte und **Akte drucken**.
- **Dokumentliste** als Tabelle auf einer normalen Folio-Seite; die Reihenfolge der Zeilen ist die Reihenfolge in jeder Akte.
- Dateien kommen über Folio (auf die Akte ziehen) oder mit dem Explorer direkt in den Akten-Ordner.
- **Zuordnen** benennt die Datei und stellt sie an die richtige Stelle; niemand tippt Nummern.
- **Akte drucken**: ausgewählte Dokumente (vorausgewählt alle) zu einer PDF zusammenfügen und im PDF-Programm öffnen.
- Vorhandene Ordner `Jahr/Vorname,Nachname,Nummer/*.pdf` lassen sich als Akten übernehmen.

## Nicht-Ziele

- Keine Fehlliste („Pflichtdokumente“), keine automatische Zuordnung ohne Klick.
- Kein Drucken aus Folio selbst (Ansatz B verworfen).

## Was auf keinen Fall passieren darf

- Eine Datei geht verloren oder wird überschrieben (Zuordnen, Doppelte, gleichzeitiges Arbeiten im Team).
- Eine Datei, die gerade noch übers Netz kopiert wird, wird halb verschoben.

## Ansätze (Drucken)

- **A. Zusammenfügen in Folio mit `pdf-lib`, Drucken im PDF-Programm (gewählt).** Zuverlässig unter Windows; die Datei
  lässt sich auch speichern oder weitergeben.
- B. Direkt aus Folio drucken: das Webview druckt PDFs (Scans in voller Auflösung) nicht zuverlässig.
- C. Zusammenfügen in Rust mit `lopdf`: gleiches Ergebnis, aufwendiger, fehleranfälliger bei Scanner-PDFs.

## Wie es funktioniert

### Dokumentliste

Eine Markdown-Seite mit `art: dokumentliste` im Front Matter (markieren über das Seitenmenü „Als Dokumentliste
markieren“, wie bei Runbooks). Die erste Tabelle der Seite gilt:

```
| Nr | Bezeichnung        |
|----|--------------------|
| 01 | Erstantrag         |
| 07 | Einkommensnachweis |
```

- Reihenfolge der Zeilen = Reihenfolge in der Akte. Leere Zeilen und Zeilen ohne Bezeichnung zählen nicht.
- „Nr“ ist die Nummer, die ihr den Dokumentarten gebt; sie dient als Vorschlag, wenn eine Datei damit beginnt.
- Eine Akte nimmt die Liste aus ihrer `buch.json` (`"liste": "<Seiten-Kennung>"`), sonst die einzige vorhandene.
  Beim Anlegen einer Akte bei mehreren Listen: Auswahl.

### Akte

- `buch.json`: `"art": "akte"`, dazu `"liste"`. Ein festes Kapitel `01 Akte` für die zugeordneten Dokumente.
- **Noch zuzuordnen** = Dateien direkt im Akten-Ordner (nicht `buch.json`, keine versteckten Dateien, kein Einbandbild)
  und Dateien im Kapitel ohne Nummer vorne. Folio zeigt nur PDFs und Bilder (jpg, png); andere Dateien werden mit
  Hinweis aufgeführt und nicht gedruckt.
- **Noch kopieren?** Eine Datei, deren Größe sich in den letzten 5 Sekunden geändert hat oder die sich nicht öffnen lässt,
  erscheint mit „wird noch kopiert …“ und lässt sich noch nicht zuordnen.
- **Zuordnen**: Datei wählen, Vorschau ansehen, Dokumentart im Auswahlfeld wählen. Beginnt der Dateiname mit einer „Nr“
  der Liste (`07.pdf`, `07_scan.pdf`, `07 Gehalt.pdf`), ist diese Art vorausgewählt. Folio verschiebt die Datei als
  `NN Bezeichnung.ext` ins Kapitel; `NN` ist die Position in der Akte. Gibt es die Art schon, heißt sie `Bezeichnung (2)`
  und steht direkt dahinter.
- **Sortierung**: nach der Reihenfolge der Liste, Gleiche in der Reihenfolge ihres Eintreffens; Dokumente, deren
  Bezeichnung nicht (mehr) in der Liste steht, ans Ende. Folio sortiert nach jedem Zuordnen und beim Öffnen der Akte, wenn
  die Reihenfolge nicht stimmt (z. B. nach einer Änderung der Liste).
- Ein Dokument lässt sich über sein Menü **neu zuordnen** (andere Art) oder **zurück nach „Noch zuzuordnen“** legen.
- Team: Zuordnen ist eine einzelne Verschiebung; hat jemand anderes die Datei gerade zugeordnet, meldet Folio
  „Schon zugeordnet“ und lädt neu. Nichts wird überschrieben (freie Namen wie überall in Folio).

### Akte drucken

Dialog mit allen Dokumenten der Akte in Reihenfolge, je mit Häkchen (vorausgewählt alle). **Drucken** fügt die
ausgewählten zu einer PDF zusammen (Bilder als eigene Seite, DIN A4), legt sie als
`<Akte> <JJJJ-MM-TT HH-MM>.pdf` in einen Ordner `Folio Druck` im temporären Ordner des Rechners und öffnet sie im
PDF-Programm. **Speichern unter…** fragt nach dem Ort. Eine PDF, die sich nicht lesen lässt (beschädigt, passwortgeschützt),
wird genannt und übersprungen; der Rest wird trotzdem zusammengefügt.

### Vorhandene Akten übernehmen

Ein Ordner im Bücherregal ohne `buch.json` und ohne Kapitel, dessen Unterordner Dateien enthalten (wie
`2025/Mustermann,Max,123456/*.pdf`), zeigt beim Öffnen: „Dieser Ordner enthält N Unterordner mit Dateien. Als Akten
übernehmen?“ Ein Klick macht den Ordner zum Regal (`regal.json`), jeden Unterordner zur Akte (`buch.json` mit
`art: akte`, Kapitel `01 Akte`); die Dateien bleiben, wo sie sind, und stehen damit unter „Noch zuzuordnen“.

### Anlegen

„Neues Buch“ bekommt die Art **Akte** (Titel z. B. „Mustermann, Max, 123456“, Regal wählbar, bei mehreren Listen
die Liste). Gibt es noch keine Dokumentliste, bietet Folio an, eine Beispiel-Liste im Buch „Vorgaben“ anzulegen.

## Prüfung

- Rust: Liste lesen (Tabelle, Leerzeilen, Spaltenreihenfolge), Akte anlegen, Noch-zuzuordnen-Erkennung, Zuordnen mit
  Doppelten, Sortieren nach geänderter Liste, unbekannte Bezeichnungen ans Ende, Übernehmen vorhandener Ordner,
  Datei verschwindet währenddessen (schon zugeordnet).
- Frontend: Akten-Ansicht (Vorschlag aus Dateiname, Zuordnen, „wird noch kopiert“), Druckdialog (Auswahl), Zusammenfügen
  mit pdf-lib (PDF + Bild, beschädigte PDF übersprungen).
- Sichtprüfung in der Vorschau.

## Selbst entschieden (bitte prüfen)

1. Zuordnung über die Bezeichnung im Dateinamen (`03 Einkommensnachweis.pdf`): bleibt im Explorer lesbar. Benennt ihr
   eine Bezeichnung in der Liste um, rutschen vorhandene Dokumente ans Ende, bis sie neu zugeordnet sind.
2. „Noch kopieren?“: 5 Sekunden ohne Größenänderung.
3. Bilder (jpg, png) werden mitgedruckt, andere Dateien nicht.
4. Druckdatei im temporären Ordner; sie wird nicht aufgeräumt, das übernimmt Windows.
