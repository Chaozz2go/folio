# Regale als echte Ordner

Stand: 02.12.2026 · Schritt 1 von 2 (Schritt 2: Akten-Buch für BAföG-Akten, eigenes Konzept)

## Worum es geht

Ein Regal ist in Folio bisher nur eine Markierung (`"regal"` in der `buch.json`). Alle Buch-Ordner liegen
nebeneinander im Bücherregal-Ordner. Für die BAföG-Akten (Jahr → Person → PDFs) und für alles Spätere soll die
Ordnerstruktur auf der Festplatte der Ansicht entsprechen: **ein Regal ist ein Ordner, darin liegen die Bücher.**

```
Bücherregal/
  2025/                          ← Regal (Ordner)
    regal.json                   ← Kennzeichen, von Folio angelegt
    Mustermann, Max, 123456/     ← Buch
      buch.json
      01 Akte/
        01 Erstantrag.pdf
  IT-Handbuch/                   ← Buch ohne Regal, wie bisher
  .buchapp/                      ← bleibt einmal pro Bücherregal
```

## Ziele

- Bücher können in einem Regal-Ordner liegen; im Explorer sieht man dieselbe Ordnung wie in Folio.
- Alles, was heute mit Büchern geht, geht auch mit Büchern im Regal: Seiten, Dateien, PDFs, Verweise, Suche,
  Verlauf, Kommentare, Sperren im Team, Neuigkeiten, Aufgaben, Runbooks, Incidents, Export, Backup.
- Bestehende Bücherregale funktionieren unverändert weiter, ohne dass etwas umgezogen wird.

## Nicht-Ziele

- Regale in Regalen (nur eine Ebene).
- Das Akten-Buch selbst (Liste, Umbenennen, Sortieren): Schritt 2.

## Was auf keinen Fall passieren darf

- Daten gehen verloren oder Verweise zeigen danach ins Leere.
- Ein bestehendes Regal ordnet Folio beim Start ungefragt um.

## Ansätze

- **A. Echte Regal-Ordner (gewählt).** Die Kennung eines Buchs bekommt das Regal davor (`2025/Mustermann, Max, 123456`).
  Das ist ehrlich auf der Festplatte und nützt auch künftig. Dafür muss Folio überall, wo es heute „erstes Stück der
  Kennung = Buch“ annimmt, das Regal berücksichtigen.
- B. Ein Bücherregal-Ordner pro Jahr: kein Umbau, aber keine Suche über Jahre und keine Hilfe für anderes.
- C. Regal bleibt Markierung: am schnellsten, erfüllt den Wunsch nach Ordnern nicht.

## Wie es funktioniert

### Was ist ein Regal-Ordner?

Ein Ordner direkt im Bücherregal-Ordner ist ein **Regal**, wenn er eine `regal.json` enthält. Folio legt sie an,
sobald es ein Regal anlegt. Ein Ordner, den jemand im Explorer anlegt (z. B. `2026`), gilt ebenfalls als Regal,
wenn er selbst keine `buch.json` und keine nummerierten Kapitel hat, aber mindestens ein Buch enthält
(Unterordner mit `buch.json` oder nummerierten Kapiteln). Alles andere ist wie bisher ein Buch.
Versteckte Ordner (`.buchapp`) zählen nie. Nur eine Ebene: In einem Regal liegen Bücher, keine Regale.

### Kennungen

- Buch: `Buch` oder `Regal/Buch`
- Kapitel: Buch + `/NN Kapitel`
- Seite oder Datei: Kapitel + `/NN Seite.md`

Aus der Kennung einer Seite ergibt sich das Buch immer als „alles außer den letzten zwei Teilen“, aus der eines
Kapitels als „alles außer dem letzten Teil“. Für Stellen, die nicht wissen, ob sie eine Seite, ein Kapitel oder
ein Buch vor sich haben, gibt es eine Hilfsfunktion, die anhand der Regal-Ordner entscheidet. Diese Hilfen gibt es
genau einmal im Backend und einmal im Frontend; alle bisherigen `split('/')`-Stellen gehen über sie.

Bücher mit gleichem Namen in verschiedenen Regalen sind erlaubt (`2025/Mustermann` und `2026/Mustermann`).
Ein Regal darf nicht so heißen wie ein Buch ohne Regal, und umgekehrt.

### Verweise

Verweise werden relativ zur Seite geschrieben, wie bisher. Statt fest `../../Buch/…` berechnet Folio den Weg
von der Seite zum Ziel (aus einem Regal hinaus also `../../../Anderes/…`). Das betrifft den Verweis-Dialog (`[[`),
Runbook-Links im Incident und die Auflösung beim Klicken. Bestehende Verweise bleiben gültig, solange niemand
etwas verschiebt.

### In ein Regal stellen, umbenennen, entfernen

- **In Regal stellen** (Buchmenü, wie heute) verschiebt den Buch-Ordner in den Regal-Ordner; ein neues Regal legt
  den Ordner samt `regal.json` an. **Aus dem Regal nehmen** verschiebt ihn zurück nach oben.
- **Regal umbenennen** benennt den Ordner um.
- Ein leeres Regal bleibt als Ordner stehen und wird in der Übersicht mit „leer“ angezeigt; **Regal entfernen** gibt
  es nur für leere Regale.
- Jede dieser Aktionen läuft über die vorhandene Umbenennungs-Verfolgung. Danach werden angepasst:
  Verweise auf das Buch und Verweise aus dem Buch hinaus, Verlauf, Kommentare, Sperren, Neuigkeiten,
  Suchindex, Favoriten, Lesezeichen, „Zuletzt bearbeitet“ und „Weiterlesen“.
- Im Team-Bereich wird nicht verschoben, solange jemand eine Seite des Buchs bearbeitet (wie heute beim Umbenennen).

### Bisherige Regal-Markierungen

Bücher mit `"regal"` in der `buch.json`, die nicht in einem Regal-Ordner liegen, erscheinen wie bisher in ihrem Regal.
In der Übersicht steht dann einmalig der Hinweis **„Regale als Ordner anlegen“**: Ein Klick zieht diese Bücher in
gleichnamige Regal-Ordner und entfernt die Markierung. Ohne Klick ändert sich nichts.
Liegt ein Buch in einem Regal-Ordner, gilt der Ordner; eine abweichende Markierung wird ignoriert.

### Privat ↔ Team

Ein Buch, das in den anderen Bereich wandert, landet dort im gleichnamigen Regal (das Folio bei Bedarf anlegt),
ohne Regal bleibt es ohne Regal. Verlauf wandert mit (wie seit 0.10).

### Was unverändert bleibt

- `.buchapp` gibt es weiterhin nur einmal pro Bücherregal; Backups packen den ganzen Ordner samt Regalen.
- Bilder und Dateien bleiben im Buch (`../bilder/…`), Verweise innerhalb eines Buchs ändern sich nicht.
- Die Übersicht gruppiert nach Regal wie bisher; Regale sortiert nach Namen.

## Prüfung

- Rust-Tests: Erkennung von Regal-Ordnern (mit und ohne `regal.json`, Explorer-Ordner, leere Ordner), Kennungen
  mit und ohne Regal in allen Shelf-Operationen, Verschieben in/aus Regal samt Verweis- und Verlaufsanpassung,
  Umbenennen eines Regals, Übernahme alter Markierungen, Bewegung zwischen Privat und Team.
- Frontend-Tests: Hilfsfunktionen für Kennungen, Öffnen von Seiten in Regal-Büchern, Verweis-Dialog aus einem Regal
  heraus, Regal-Menü.
- Alle bestehenden Tests laufen weiter (alte Struktur = Bücher ohne Regal).
- Sichtprüfung in der Vorschau.

## Selbst entschieden (bitte prüfen)

1. Kennzeichen `regal.json`, dazu die Erkennung von im Explorer angelegten Jahres-Ordnern.
2. Nur eine Regal-Ebene.
3. Alte Markierungen werden nur auf Knopfdruck zu Ordnern.
4. Leere Regale bleiben stehen, bis man sie entfernt.
5. Beim Wechsel Privat ↔ Team bleibt das Regal erhalten.

## Für Schritt 2 vorgemerkt

Die vorhandene Struktur `Jahr/Vorname,Nachname,Nummer/*.pdf` hat keine Kapitel; das Akten-Buch übernimmt solche
Ordner („Akten übernehmen“) und legt das Kapitel an. Liste, Umbenennen, Sortierung und doppelte Nummern
klärt das Konzept für Schritt 2.
