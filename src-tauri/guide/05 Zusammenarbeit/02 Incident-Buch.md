# Incident-Buch

Ein **Incident-Buch** hält Störungen fest: was passiert ist, wer sich kümmert, was getan wurde und was ihr daraus lernt. Am besten liegt es im Team-Bereich, dann arbeiten alle am selben Buch.

## Anlegen

**Neues Buch** → **Incident-Buch** wählen. Das Buch bringt das Kapitel **Vorgaben** mit:

- **Checkliste P1** bis **Checkliste P4:** die Pflichtschritte je Priorität. Passt sie an eure Abläufe an.
- **Systeme:** eure Systeme, eines pro Zeile. Macht ihr daraus einen Verweis auf die Anleitung im Handbuch (beim Bearbeiten `[[`), zeigt jeder Incident mit diesem System den Knopf **Runbook** dazu.

## Die Übersicht

Ein Incident-Buch öffnet sich mit einer **Tafel**: eine Spalte pro Phase, eine Karte pro Incident, farbig nach Priorität. Oben stehen die Zahlen des Monats: wie viele Incidents, davon P1, die durchschnittliche Zeit bis zur Behebung und das am häufigsten betroffene System. Darunter sammelt Folio die **offenen Folgeaufgaben** aller Incidents, überfällige zuerst.

Über **Liste** wechselst du zur Tabelle mit Filtern. **Neuer Incident** fragt nach Titel, Priorität und Systemen. Der Incident bekommt die nächste Nummer, zum Beispiel `INC-2026-0042`, und die Checkliste seiner Priorität unter **Maßnahmen**.

## Phasen

| Phase         | Bedeutung                                          |
| ------------- | -------------------------------------------------- |
| Untersuchen   | Die Störung läuft.                                 |
| Behoben       | Läuft wieder, noch nicht sicher, ob es hält.       |
| Beobachten    | Wird eine Weile beobachtet.                        |
| Nachbereitung | Ursache, Lessons Learned und Folgeaufgaben klären. |
| Abgeschlossen | Alles erledigt.                                    |

Der Knopf oben rechts auf der Incident-Seite führt zur nächsten Phase. **Behoben** merkt sich die Uhrzeit, daraus rechnet Folio die Dauer.

## Rollen

- **Leitung:** koordiniert und entscheidet.
- **Technik:** sucht und behebt.
- **Kommunikation:** informiert die Betroffenen.

**Ich übernehme** macht dich zur Leitung. Wird die Priorität erhöht, kommen die fehlenden Schritte der neuen Checkliste dazu.

## Die Zeitlinie

Art wählen (**Beobachtung**, **Maßnahme**, **Entscheidung** oder **Kommunikation**), Text eintippen, Enter: Folio trägt den Eintrag mit Uhrzeit und deinem Namen ein. Die Zeitlinie zeigt jede Art in ihrer Farbe. Der Stern markiert wichtige Momente.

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
