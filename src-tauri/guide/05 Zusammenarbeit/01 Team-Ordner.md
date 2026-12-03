# Team-Ordner

Folio hat zwei Bereiche: **Privat** für deine eigenen Bücher und **Team** für Bücher, die ihr gemeinsam pflegt. Jeder hat Folio auf seinem eigenen Rechner; der Team-Bereich liegt in einem gemeinsamen Ordner, meist auf einem Netzlaufwerk.

## Einrichten

Am einfachsten im **Einrichtungsassistenten**: Er fragt beim ersten Start nach deinem Namen und dem Team-Ordner, und unter **Einstellungen → Einrichtung** lässt er sich jederzeit wieder starten. Oder einzeln:

1. **Einstellungen → Dein Name:** So sehen dich die anderen. Vorgegeben ist dein Windows-Anmeldename.
2. **Einstellungen → Team-Ordner:** Den gemeinsamen Ordner eintragen, zum Beispiel `\\server\freigabe\Folio`, oder über **Durchsuchen…** wählen und **Übernehmen** klicken.
3. Oben links erscheint der Schalter **Privat | Team**. Ein Klick wechselt den Bereich.

Alle im Team tragen denselben Ordner ein. Wer Folio an andere weitergibt, kann neben die `Folio.exe` eine Datei `team.txt` legen, in deren erster Zeile der Team-Ordner steht. Der Einrichtungsassistent trägt ihn dann beim ersten Start von selbst ein. Wer den Team-Ordner öffnet, hinterlässt dort seinen Namen. So kennt Folio alle im Team und schlägt die Namen bei `@` und bei den Rollen eines Incidents vor. Unter **Einstellungen** siehst du, wer schon bekannt ist.

## Wer bearbeitet gerade?

Wer im Team-Bereich auf **Bearbeiten** klickt, sperrt die Seite für die anderen. Sie sehen dann zum Beispiel „Anna bearbeitet diese Seite seit 14:02 Uhr“ und können die Seite nur lesen. In der Kapitelleiste steht ein kleiner Stift neben der Seite.

- Bei **Fertig**, beim Wechsel auf eine andere Seite oder beim Schließen von Folio wird die Seite wieder frei.
- Nach **15 Minuten ohne Eingabe** beendet Folio das Bearbeiten von selbst. Alles ist dann gespeichert, und eine vergessene Seite blockiert niemanden.
- Stürzt ein Rechner ab, gibt Folio die Seite nach etwa zwei Minuten von selbst frei.
- Im Notfall hebt **Sperre aufheben…** die Sperre eines anderen auf, nach einer Rückfrage. Was er noch nicht gespeichert hat, geht dabei verloren.
- Änderungen der anderen erscheinen beim Lesen von selbst, spätestens nach ein paar Sekunden.
- Eine Seite, die jemand bearbeitet, lässt sich nicht umbenennen, verschieben oder löschen. Dasselbe gilt für Seiten davor im selben Kapitel, weil dabei die Seiten dahinter neu nummeriert würden. Neue Seiten am Ende eines Kapitels gehen immer.

> [!NOTE]
> Im privaten Bereich gibt es keine Sperren, dort arbeitest nur du.

## Zwischen Privat und Team verschieben

- **Ein ganzes Buch:** Menü **…** am Buch → **Ins Team verschieben…** bzw. **In Privat verschieben…**.
- **Eine Seite:** Rechtsklick auf die Seite → **In anderes Buch verschieben…**, dann oben den **Bereich** wählen.

Bilder und Dateien kommen mit. Verweise aus dem alten Bereich auf das Verschobene funktionieren danach nicht mehr.

## Schnellnotizen bleiben privat

Eine **Schnellnotiz** (`Strg + Alt + N`) landet immer in deinem eigenen Buch „Eingang“, auch wenn du gerade im Team bist. Folio wechselt dafür nach **Privat**.

## Nur lesen und Versionen

- Hast du im Team-Ordner nur Leserechte, zeigt Folio das oben an. Du kannst alles lesen, aber nichts ändern.
- Gelöschtes landet im **Papierkorb** des Team-Ordners. Dort sehen alle, wer was gelöscht hat, und jeder kann es 30 Tage lang zurückholen.
- Folio merkt sich im Team-Ordner, welche Version ihn zuletzt benutzt hat. Hat jemand schon eine neuere Version, erscheint ein Hinweis: Bitte aktualisiere dann, bevor du etwas änderst.

## Wenn das Netzlaufwerk fehlt

Ohne Netzwerk oder VPN ist der Team-Bereich nicht erreichbar; der Schalter zeigt das an. Statt leerer Listen erscheint dann der Hinweis **Team-Ordner nicht erreichbar**. Folio prüft alle paar Sekunden weiter und öffnet die Team-Bücher von selbst, sobald der Ordner wieder da ist. Mit **Zu meinen Büchern** wechselst du solange nach Privat. Deine privaten Bücher funktionieren ganz normal weiter. Die tägliche Sicherung des Team-Ordners macht nur ein Rechner pro Tag.
