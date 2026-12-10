# Verlauf und Backups

## Wer hat zuletzt geändert?

Unter jeder Seite steht, wer sie zuletzt geändert hat und wann, zum Beispiel „Zuletzt geändert von Anna · Heute, 14:32“. Das gilt für private Bücher genauso wie im Team, und es bleibt erhalten, wenn du ein Buch oder eine Seite ins Team verschiebst. Ein Klick darauf öffnet die früheren Fassungen.

## Frühere Fassungen einer Seite

Folio hebt beim Speichern frühere Fassungen jeder Seite auf, höchstens alle 10 Minuten eine und jeweils 30 Tage lang. Bei jeder Fassung steht, wer sie geschrieben hat.

- Oben rechts auf das **Uhr-Symbol** klicken, oder rechts in der Seitenleiste auf **Versionen**.
- Eine Fassung wählen, um sie zu lesen.
- **Was sich seitdem geändert hat** zeigt den Unterschied zur jetzigen Seite: Rot stand in der Fassung und ist heute weg, Grün ist seitdem dazugekommen.
- **Wiederherstellen** holt sie zurück. Die jetzige Fassung wird vorher selbst gesichert, es geht also nichts verloren.

## Automatische Backups

Folio sichert dein ganzes Bücherregal als ZIP-Datei, von Haus aus einmal am Tag, und behält die letzten 14 Sicherungen. Unter **Einstellungen → Sicherungen → Automatisch sichern** stellst du ein, wie oft (stündlich, alle 4 oder 12 Stunden, täglich, wöchentlich oder aus) und wie viele Sicherungen bleiben (7, 14, 30 oder 60). Folio prüft im Hintergrund, solange es läuft, ob eine Sicherung fällig ist, für dein eigenes Regal und den Team-Ordner, egal welcher Bereich gerade offen ist. Eine neue Sicherung entsteht nur, wenn sich seit der letzten etwas geändert hat; ein Wochenende ohne Änderungen füllt den Ordner also nicht mit gleichen Sicherungen.

- Unter **Einstellungen → Sicherungen** siehst du, wann die letzte Sicherung war. **Jetzt sichern** legt sofort eine an. Stimmt etwas nicht, zeigt es die Glocke oben rechts.
- **Ordner ändern…** legt fest, wohin die Sicherungen gehen, zum Beispiel auf einen USB-Stick, eine externe Festplatte oder in OneDrive. **Wieder neben das Regal** stellt den Standard wieder her.
- **Sicherungen öffnen** zeigt den Ordner mit allen ZIP-Dateien.
- **Sicherung einspielen…** (unter **Einstellungen → Sicherungen**) holt das ganze Regal auf den Stand einer ZIP-Datei zurück. Folio fragt vorher nach und legt den jetzigen Stand als eigene Sicherung „… vor Wiederherstellung“ ab; damit lässt sich das Einspielen wieder rückgängig machen. Bearbeitet gerade jemand im Regal eine Seite, wartet Folio, bis sie frei ist; während des Einspielens kann niemand im Regal etwas öffnen oder bearbeiten. Diese Sicherungen „… vor Wiederherstellung“ zählen nicht zu den aufbewahrten, von ihnen bleiben die letzten 5. Das Protokoll bleibt beim Einspielen erhalten. Der Backup-Ordner muss außerhalb des Regals liegen.

### Ein einzelnes Buch aus einer Sicherung

Willst du nur wissen, was letzten Dienstag in einer bestimmten Akte stand, musst du nicht das ganze Regal zurücksetzen. Unter **Einstellungen → Sicherungen** wählt **Ein Buch daraus öffnen…** eine Sicherung; dann suchst du das Buch oder die Akte heraus. Folio legt es als Kopie neben das jetzige, samt Bildern und Anhängen, zum Beispiel „Max, Anna (Sicherung 01.12.2026 21:44)“. Alle anderen Bücher bleiben, wie sie sind. Die Kopie wird selbst nicht gesichert; brauchst du sie nicht mehr, löschst du sie wie jedes Buch.

### Bücher aus den Sicherungen nehmen

Große Bücher, die du anderswo schon hast, zum Beispiel ein Buch mit Zeitschriften-PDFs, machen jede Sicherung um Gigabytes größer. Im Bücherregal öffnet ein Rechtsklick auf das Buch (oder **…** unter dem Einband) das Menü, dort schaltet **In Sicherungen aufnehmen** das Buch aus den Sicherungen heraus und wieder hinein. **Hefte**-Bücher sind von Haus aus nicht dabei.

- Ein Buch außerhalb der Sicherungen löst auch keine neue Sicherung aus, wenn sich darin etwas ändert.
- Unter **Einstellungen → Sicherungen** steht, welche Bücher nicht gesichert werden und wie groß sie sind.
- Beim **Einspielen** einer Sicherung bleiben diese Bücher so, wie sie jetzt sind; Folio löscht oder ersetzt sie nicht.
- Im Team-Ordner gilt der Schalter für alle, denn er steht im Buch.

> [!WARNING]
> Was nicht gesichert wird, kann Folio auch nicht wiederherstellen. Nimm nur Bücher heraus, deren Inhalt du noch woanders hast.

## Protokoll

Unter **Einstellungen → Protokoll** steht, wer wann was gemacht hat: angelegt, geändert, umbenannt, verschoben, gelöscht, wiederhergestellt, kommentiert, Sicherung eingespielt. Du kannst nach Person, Zeitraum (24 Stunden, 3 Tage, 7 Tage; weiter zurück lädt Folio nicht) und Stichworten filtern. Bearbeitungen einer Seite stehen höchstens alle 10 Minuten darin. Im Team-Ordner sieht jeder das Protokoll aller.

Ist die letzte Sicherung älter als drei Tage oder der Backup-Ordner nicht erreichbar (USB-Stick nicht eingesteckt?), erscheint unten rechts ein Hinweis und neben **Backups** ein Ausrufezeichen.

> [!IMPORTANT]
> Liegen die Sicherungen neben deinem Bücherregal, sind sie auf demselben Rechner. Wähle besser einen Ordner auf einem anderen Laufwerk, damit sie auch einen Festplattenschaden überstehen.

Für den **Team-Ordner** gilt eine gemeinsame Einstellung: Wechsle in den Team-Bereich und öffne **Einstellungen → Sicherungen**. Ordner, Rhythmus und Anzahl stellst du dort für alle ein; Folio speichert sie im Team-Ordner. Von Haus aus liegen die Sicherungen neben dem Team-Ordner; besser ist ein Ordner auf einem anderen Server oder NAS. Gesichert wird von dem Folio, das gerade läuft und zuerst dran ist, und unter **Letzte Sicherung** steht, wer es war.

## Lesekopie für den Notfall

Was nützt die beste Anleitung, wenn der PC mit Folio oder das Netzlaufwerk gerade ausgefallen ist? Dafür legt Folio bei jeder Sicherung eine **Lesekopie** neben die Backups: alle Bücher als einfache Webseiten, die jeder Browser öffnet, ohne Folio und ohne Netzwerk. Die Startseite `index.html` listet die Bücher und durchsucht alle Seiten; Bilder, PDFs und Anhänge sind dabei, Verweise zwischen Seiten funktionieren.

- **Einstellungen → Sicherungen → Lesekopie öffnen** zeigt sie im Browser.
- **Auf USB-Stick speichern…** legt eine eigene Lesekopie in einen Ordner deiner Wahl, z. B. für den Notfallordner im Serverraum.
- Bücher, die nicht gesichert werden (etwa Hefte), fehlen auch in der Lesekopie.
- Geändert wird nur in Folio: Die Lesekopie wird bei der nächsten Sicherung einfach ersetzt.
