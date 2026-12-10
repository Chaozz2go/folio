# Vorlagen

Seiten, die du immer wieder brauchst, speicherst du als **Vorlage**: zum Beispiel ein Besprechungsprotokoll, einen Störungsbericht oder eine Checkliste für neue Mitarbeiter.

## Vorlage anlegen

Unter **Vorlagen** in der Navigation links auf **Neue Vorlage** klicken, einen Namen vergeben und den Inhalt mit denselben Werkzeugen wie auf einer Seite gestalten. **Speichern** klicken, fertig.

## Seite als Vorlage speichern

1. Eine Seite so gestalten, wie die Vorlage aussehen soll.
2. In der Kapitelleiste mit der rechten Maustaste auf die Seite klicken.
3. **Als Vorlage speichern…** wählen und einen Namen vergeben.

## Seite aus einer Vorlage anlegen

Beim Bearbeiten unter einem Kapitel auf **Aus Vorlage…** klicken, die Vorlage wählen, Titel eingeben, fertig.

## Platzhalter

Was sich bei jeder Seite ändert, schreibst du in doppelte geschweifte Klammern, zum Beispiel `{{Server}}` oder `{{Ticket}}`. Beim Anlegen einer Seite aus der Vorlage fragt Folio unter **Ausfüllen** nach jedem Platzhalter und setzt den Wert überall ein, wo er steht, auch in Codeblöcken. Leer gelassen bleibt der Platzhalter auf der Seite stehen, dann siehst du, was noch fehlt.

Diese Platzhalter füllt Folio selbst:

| Platzhalter   | Wird zu                             |
| ------------- | ----------------------------------- |
| `{{Datum}}`   | das heutige Datum, z. B. 10.12.2026 |
| `{{Uhrzeit}}` | die Uhrzeit, z. B. 14:05            |
| `{{Jahr}}`    | das Jahr                            |
| `{{Ich}}`     | dein Name                           |
| `{{Titel}}`   | der Titel der neuen Seite           |

Auch Runbooks dürfen Platzhalter haben: Übernimmt ein Incident die Checkliste, werden `{{System}}` (die Systeme des Incidents), `{{Incident}}` (seine Nummer) und die Platzhalter oben eingesetzt.

## Vorlagen bearbeiten

Unter **Vorlagen** siehst du jede Vorlage so, wie die neue Seite aussehen wird. Mit **Bearbeiten** änderst du Inhalt und Namen, mit **Speichern** übernimmst du die Änderungen. Seiten, die schon aus der Vorlage angelegt wurden, bleiben, wie sie sind. **Löschen** entfernt eine Vorlage.

## Beispiel: Störungsbericht

**Datum:**
**Gemeldet von:**
**Betroffenes System:**

- [ ] Ursache gefunden
- [ ] Behoben
- [ ] Nutzer informiert
