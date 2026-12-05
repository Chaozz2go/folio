# Incident-Buch

Ein **Incident-Buch** hält Störungen fest: was passiert ist, wer sich kümmert, was getan wurde und was ihr daraus lernt. Am besten liegt es im Team-Bereich, dann arbeiten alle am selben Buch.

## Anlegen

**Neues Buch** → **Incident-Buch** wählen. Das Buch bringt das Kapitel **Vorgaben** mit:

- **Checkliste P1** bis **Checkliste P4:** die Pflichtschritte je Priorität. Passt sie an eure Abläufe an.
- **Systeme:** eure Systeme, eines pro Zeile. Sie stehen beim Anlegen eines Incidents zur Auswahl.

## Die Übersicht

Ein Incident-Buch öffnet sich mit einer **Tafel**: eine Spalte pro Phase, eine Karte pro Incident, farbig nach Priorität. Oben stehen die Zahlen des Monats: wie viele Incidents, davon P1, die durchschnittliche Zeit bis zur Behebung und das am häufigsten betroffene System. Darunter sammelt Folio die **offenen Folgeaufgaben** aller Incidents, überfällige zuerst.

Über **Liste** wechselst du zur Tabelle mit Filtern. **Neuer Incident** fragt nach Titel, Priorität und Systemen. Der Incident bekommt die nächste Nummer, zum Beispiel `INC-2026-0042`, und die Checkliste seiner Priorität unter **Maßnahmen**.

## Phasen

| Phase         | Bedeutung                                          |
| ------------- | -------------------------------------------------- |
| Untersuchen   | Die Störung läuft.                                 |
| Beobachten    | Läuft wieder; es wird beobachtet, ob es hält.      |
| Nachbereitung | Ursache, Lessons Learned und Folgeaufgaben klären. |
| Abgeschlossen | Alles erledigt.                                    |

Der Knopf oben rechts auf der Incident-Seite führt zur nächsten Phase. **Dienst wiederhergestellt** merkt sich die Uhrzeit, daraus rechnet Folio die Ausfalldauer, und wechselt zu **Beobachten**. Incidents, die noch auf „Behoben“ stehen, zählen als „Beobachten“.

## Rollen

- **Leitung:** koordiniert und entscheidet.
- **Technik:** sucht und behebt.
- **Kommunikation:** informiert die Betroffenen.

**Ich übernehme** macht dich zur Leitung. Wird die Priorität erhöht, kommen die fehlenden Schritte der neuen Checkliste dazu.

## Runbooks

Ein **Runbook** ist eine Anleitung für den Störungsfall: was prüfen, wie wiederherstellen, wen anrufen. Es ist eine ganz normale Seite, am besten im Handbuch neben der Beschreibung des Systems.

- **Markieren:** In der Kapitelleiste mit der rechten Maustaste auf die Seite klicken und **Als Runbook markieren** wählen. Oben auf der Seite erscheint eine Leiste: Dort trägst du die **Systeme** ein, für die es gilt, zum Beispiel `Shibboleth, LDAP`, und wer **verantwortlich** ist.
- **Im Incident:** Ein Incident mit einem dieser Systeme zeigt den Knopf **Runbook Shibboleth** von selbst, egal in welchem Buch das Runbook liegt. **Checkliste übernehmen** trägt seine Checkboxen unter **Maßnahmen** ein; das Runbook selbst bleibt unverändert, und die Zeitlinie vermerkt, woher die Punkte kommen.
- **Aus der Liste wählen:** **Runbook wählen…** zeigt alle Runbooks zum Durchsuchen (Titel, System, Verantwortliche). Das gewählte steht dann beim Incident, auch ohne passendes System; das × löst es wieder (nach einer Rückfrage).
- **Fehlt eins:** Steht bei einem System „Kein Runbook für VPN“, legt **anlegen** eine neue Runbook-Seite mit Prüfschritten zum Ausfüllen an.
- **Hat es funktioniert?** Geht der Incident in die **Nachbereitung**, fragt Folio nach jedem Runbook: **Ja** vermerkt im Runbook „Im Einsatz geprüft am …“ mit der Incident-Nummer. **Korrektur nötig** legt eine Folgeaufgabe an, die bei dir unter **Meine Aufgaben** erscheint.

So zeigt jedes Runbook, wann es zuletzt wirklich geholfen hat, und das ist aussagekräftiger als das Datum der letzten Änderung.

> [!TIP]
> Verweise auf der Seite **Systeme** (aus früheren Versionen) funktionieren weiter: Hat ein System noch kein markiertes Runbook, zeigt der Incident den Verweis von dort.

## Die Zeitlinie

Art wählen (**Beobachtung**, **Maßnahme**, **Entscheidung** oder **Kommunikation**), Text eintippen, Enter: Folio trägt den Eintrag mit Uhrzeit und deinem Namen ein. **Umschalt + Enter** beginnt eine neue Zeile, für längere Einträge. Einen **Screenshot** fügst du mit **Strg + V** ein oder ziehst ein Bild hinein; es steht dann im selben Eintrag. **Dateien aller Art** (ein Log, ein Mitschnitt als `.pcap`, ein ZIP …) ziehst du ebenso hinein oder wählst sie über die **Büroklammer**: Folio legt sie bei den Dateien des Buchs ab, der Eintrag verlinkt sie mit 📎. Ein Klick auf den Link öffnet eine **Vorschau**: Logs und andere Textdateien stehen dort mit Zeilennummern, die Suche zeigt nur die Zeilen mit dem Suchwort. Für einen Mitschnitt nennt die Vorschau das passende Programm (Wireshark); **Mit Programm öffnen** und **Im Ordner zeigen** gibt es für jede Datei. **Aufzählungen** bleiben Aufzählungen, ob getippt (`- Punkt`, `1. Punkt`) oder aus Word, Outlook, Teams oder einer Webseite eingefügt, auch mit Unterpunkten. Die Zeitlinie zeigt jede Art in ihrer Farbe. Der Stern markiert wichtige Momente.

Ist etwas um 09:12 passiert und du kommst erst um 09:25 zum Schreiben, trägst du im Feld mit der Uhr neben **Eintragen** die Ereigniszeit ein (leer heißt jetzt). Der Eintrag steht dann mit 09:12 in der Zeitlinie, mit dem Hinweis „nachgetragen 09:25“. Ein angefangener Eintrag geht nicht verloren, wenn du zwischendurch das Runbook öffnest: Text, Art, Stern, Screenshots und Dateien warten, bis du einträgst oder mit **×** verwirfst.

Beim Bearbeiten erscheinen neben jedem Eintrag zwei kleine Knöpfe: ★ markiert ihn als wichtig, ⊘ blendet ihn im Bericht aus. Die Uhrzeit lässt sich einfach im Text korrigieren.

> [!TIP]
> Einträge gehen auch, während jemand anderes den Incident bearbeitet. Sie erscheinen bei ihm sofort, ohne dass seine Änderungen verloren gehen.

## Statusmeldung

**Statusmeldung** schreibt einen kurzen Text aus Phase, Priorität, Auswirkung und dem letzten Eintrag, bei P1 und P2 mit der Uhrzeit der nächsten Meldung. Kopieren, in Mail oder Teams einfügen, und auf Wunsch in der Zeitlinie vermerken.

## Folgeaufgaben

Unter **Folgeaufgaben** stehen Aufgaben für danach, mit Person und Datum:

```markdown
- [ ] Firewall-Änderungen nur nach Vier-Augen-Prinzip — Anna bis 15.12.2026
```

So erscheinen sie in der Übersicht. Abhaken erledigt sie.

## Bericht

Über **Exportieren** wird ein Incident zum PDF- oder Word-Bericht. Phase, Priorität, Dauer und Rollen stehen als Tabelle unter der Überschrift; ausgeblendete Einträge fehlen.
