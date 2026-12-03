# Neues Aussehen nach den Mockups — Konzept

## Warum
Der Nutzer hat sieben Mockups geliefert (Startseite, Bücherregal, Incidents, Akten, Buchansicht, Team,
Übersicht). Folio soll damit reifer und einheitlicher aussehen und einen echten Einstieg bekommen. Die
Mockups sind „ein wenig ausgeartet“: übernommen wird, was Folios Daten schon tragen.

## Ziele
- Eine einheitliche Seitenleiste und Kopfzeile in allen Ansichten.
- Eine Startseite als Einstieg (Weiterlesen, Zuletzt bearbeitet, Aufgaben, aktive Incidents, Team-Aktivität,
  Meine Bücher).
- Bücherregal, Incidents, Team und Buchansicht im Stil der Mockups (Serifen-Überschriften, Grün/Beige, Karten).

## Nicht-Ziele (mit dem Nutzer abgestimmt)
- Keine Profilbilder und keine Online-Punkte: Mitglieder als Initialen.
- Keine Prozentangaben (Lesefortschritt, Buchfortschritt).
- Kein „Mitglied einladen“ (es gibt keine Konten, das Team ist ein Ordner), kein „Hilfe & API“.
- Bei Incidents keine Reiter „Analytics“ und „Berichte“.
- Akten werden kein Vorgangssystem mit Aktenzeichen, Status und Frist: „Akten“ in der Seitenleiste führt zu
  den Büchern der Art „Akte“ (eins → direkt öffnen, mehrere → Liste).

## Anti-Ziele
- Nichts, was Tabs, Nebeneinander, Sperren, Blättern oder das Speichern verschlechtert.
- Keine erfundenen Zahlen: jede Kennzahl kommt aus echten Daten.

## Ansätze
- **Schritt für Schritt in Paketen, jedes einzeln nach main** (gewählt): nutzbarer Zwischenstand nach
  jedem Paket, bestehende Tests bleiben das Netz.
- Kompletter Neubau der Oberfläche in einem Branch: Wochen ohne Zwischenstand, alles neu zu testen.

## Pakete (Reihenfolge vom Nutzer bestätigt)
1. **Grundgerüst**: Seitenleiste (Startseite, Bücherregal, Aufgaben, Incidents, Akten, Team nur im
   Team-Bereich; darunter Favoriten als ausklappbare Liste, Vorlagen und Einstellungen), Kopfzeile mit
   Suche, Schnellnotiz, Glocke (Erwähnungen, fällige Aufgaben, Backup-Hinweis), Hilfe (öffnet das
   Einführungsbuch). Neuer Look: Serifen-Überschriften, Blatt-Logo. „Incidents“ und „Akten“ springen
   zunächst zu den Büchern ihrer Art.
2. **Startseite**: Begrüßung nach Tageszeit, Weiterlesen (letzte Seite je Buch), Zuletzt bearbeitet,
   Meine Aufgaben, aktive Incidents, Team-Aktivität (Protokoll), Meine Bücher. Wird die Startansicht.
3. **Bücherregal neu**: Regale als Reiter mit Anzahl, Suche, Sortierung, Kachel/Liste, Cover mit Bildmotiv
   (Grafiken liefert der Nutzer: Cover-Hintergründe ~600×840 ohne Text, Berg-Illustration, Logo als SVG).
4. **Incidents-Übersicht**: über alle Incident-Bücher; Kennzahlen, aktive Incidents mit Filtern, Timeline
   des gewählten, Verteilung nach Status und Priorität, passende Runbooks.
5. **Team-Seite**: Mitglieder (Initialen, Bereich), gemeinsame Bücher, Aktivität, offene Aufgaben, letzte
   Kommentare.
6. **Buchansicht**: Brotkrumen, Seitenkopf mit Symbol und Schlagwörtern, Hinweiskasten „Kurz gesagt“,
   Code mit Zeilennummern.

## Entscheidungen von mir (korrigierbar)
- „Zuletzt bearbeitet“ verschwindet aus der Seitenleiste (Karte auf der Startseite mit „Alle anzeigen“);
  „Backups“ ebenso (steht unter Einstellungen → Sicherungen, die Glocke weist auf Probleme hin).
- „Vorlagen“ bleibt unten neben „Einstellungen“.
- Das Blatt-Logo ist bis zur SVG des Nutzers das Lucide-Symbol „Leaf“.
- Die Schrift der Überschriften ist die vorhandene Buchschrift (Georgia), keine neue Schriftdatei.

## Dem Bauenden überlassen
Abstände, genaue Farbtöne innerhalb der bestehenden Farbvariablen, Reihenfolge der Glocken-Einträge.
