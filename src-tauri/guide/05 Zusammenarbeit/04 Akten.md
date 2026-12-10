# Akten

Eine **Akte** sammelt Dokumente einer Person oder eines Vorgangs, zum Beispiel eine BAföG-Akte. Die Dateien kommen mit beliebigen Namen an, aus dem Scanner oder aus Mails. Du siehst jede einmal an und wählst ihre Dokumentart; Folio benennt sie und stellt sie an die richtige Stelle. So wird die Akte immer in derselben Reihenfolge gedruckt.

## Die Dokumentliste

Welche Dokumentarten es gibt und in welcher Reihenfolge sie in der Akte stehen, legt eine **Dokumentliste** fest. Das ist eine normale Seite mit einer Tabelle:

| Nr  | Bezeichnung                   |
| --- | ----------------------------- |
| 01  | Erstantrag                    |
| 02  | Immatrikulationsbescheinigung |
| 03  | Einkommensnachweis            |

- Die Reihenfolge der Zeilen ist die Reihenfolge in jeder Akte. Verschiebst du eine Zeile, sortiert Folio die Akten beim nächsten Öffnen neu.
- Eine Seite wird zur Dokumentliste über die rechte Maustaste in der Kapitelleiste: **Als Dokumentliste markieren**.
- Gibt es noch keine Liste, legt **Beispiel-Liste anlegen** in einer Akte eine im Buch **Akten-Vorgaben** an.

Das Buch **Akten-Vorgaben** gehört zu den Akten: Es hält die Dokumentlisten, nach denen jede Akte sortiert wird. Legt Folio es mit der Beispiel-Liste an, ist es gleich gesperrt, damit niemand aus Versehen eine Liste ändert. Zum Ändern einfach bearbeiten und **Für diesmal entsperren** bestätigen. In älteren Versionen hieß es nur „Vorgaben“; Folio benennt es beim Öffnen des Regals einmal um, der Ordner auf der Festplatte und alle Akten bleiben dabei, wie sie sind.

> [!NOTE]
> **Akten-Vorgaben** sind etwas anderes als die [Vorlagen](../03%20Finden%20und%20Ordnen/03%20Vorlagen.md): Vorlagen sind Muster für neue Seiten, die Akten-Vorgaben legen fest, welche Dokumente in eine Akte gehören.

## Eine Akte anlegen

**Neues Buch** → **Akte** wählen, Titel eingeben, zum Beispiel „Mustermann, Max, 123456“. Am besten steht jede Akte im Regal ihres Jahres. Gibt es mehrere Dokumentlisten, wählst du hier die passende.

## Dateien hinein

- Dateien auf die geöffnete Akte ziehen, oder
- mit dem Explorer direkt in den Ordner der Akte kopieren, auch ohne dass Folio läuft.

Beides landet unter **Noch zuzuordnen**. Ganz oben in der Kapitelleiste der Akte steht immer **Übersicht**, daneben in Orange, wie viele Dateien noch zuzuordnen sind. So siehst du es auch, während du ein Dokument liest, und bist mit einem Klick zurück. Eine Datei, die gerade noch übers Netz kopiert wird, zeigt „wird noch kopiert …“ und lässt sich erst danach zuordnen.

## Zuordnen

1. Unter **Noch zuzuordnen** eine Datei anklicken; rechts erscheint die Vorschau.
2. Im Auswahlfeld die **Dokumentart** wählen. Beginnt der Dateiname mit einer Nummer der Liste (`07.pdf`, `07_scan.pdf`), ist sie schon vorausgewählt.
3. **Zuordnen** klicken.

Ziehst du mehrere Scans auf einmal hinein, beginnt Folio mit dem ersten, geht nach dem Zuordnen in der Reihenfolge des Stapels weiter und zeigt neben **Zuordnen**, wo du bist, etwa „2 von 10“.

Kommt eine Art zweimal vor, heißt das zweite Dokument zum Beispiel „Einkommensnachweis (2)“ und steht direkt hinter dem ersten. Der Pfeil neben einem Dokument legt es zurück unter **Noch zuzuordnen**, etwa um es neu zuzuordnen.

## Eingangsstempel

Ein zugeordnetes Dokument kannst du wie auf Papier mit dem Eingangsdatum stempeln:

1. Das Dokument öffnen und oben in der Leiste auf **Eingangsstempel** klicken.
2. Auf die Stelle der Seite klicken, wo der Stempel hin soll, am besten in einen freien Rand. **Esc** bricht ab.
3. Datum prüfen (vorgeschlagen ist heute) und **Stempeln**.

Der rote Stempel mit „EINGEGANGEN“, Datum und Namen wird fest in die PDF geschrieben. Er ist also beim Drucken und auch ohne Folio zu sehen, etwa wenn du die Datei weiterleitest. Folio hebt die Datei ohne Stempel zusätzlich auf: Ein erneuter Klick auf **Eingangsstempel** ändert das Datum, setzt den Stempel woanders hin oder entfernt ihn wieder. Geschützte und digital signierte PDFs lassen sich nicht stempeln (die Signatur würde sonst ungültig).

## Akte drucken

**Akte drucken** zeigt alle Dokumente mit Häkchen. Folio fügt die gewählten in der Reihenfolge der Akte zu einer PDF zusammen und öffnet sie in deinem PDF-Programm; dort druckst du wie gewohnt. **Speichern unter…** legt die PDF stattdessen dort ab, wo du willst. Fotos (JPG, PNG) kommen als eigene Seite mit; eine PDF, die sich nicht lesen lässt, nennt Folio.

- Brauchst du nur einen Teil, nimmt **Keine** alle Häkchen weg, **Alle** setzt sie wieder; darüber steht, wie viele gewählt sind („2 von 30 ausgewählt“).
- Fehlt ein gewähltes Dokument (verschoben, umbenannt oder nicht lesbar), druckt Folio nicht einfach weiter, sondern sagt zuerst: „11 von 12 Dokumenten bereit. Es fehlt: …“. **Erneut versuchen** schaut noch einmal nach, **Mit 11 Dokumenten fortfahren** gibt die PDF ohne das fehlende aus.

## Vorhandene Akten übernehmen

Hast du schon Ordner wie `2025/Mustermann,Max,123456/` mit PDFs darin, öffne den Jahres-Ordner in Folio und klicke **Als Akten übernehmen**. Folio macht daraus ein Regal mit einer Akte pro Unterordner. Die Dateien bleiben unverändert liegen und stehen danach unter **Noch zuzuordnen**.
