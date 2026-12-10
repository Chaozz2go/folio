# Server-Logbuch

Im **Server-Logbuch** hältst du fest, was an welchem Server wann gemacht wurde: Updates, Änderungen, Störungen, kurze Notizen. Jeder Server hat eine eigene Seite, der neueste Eintrag steht oben.

## Anlegen

**Logbuch** in der Navigation öffnet die Übersicht. Gibt es noch keins, legt **Server-Logbuch anlegen** es an. Alternativ wählst du beim **Neuen Buch** die Art **Server-Logbuch**. Im Team-Bereich teilen sich alle dasselbe Logbuch.

**Server hinzufügen** legt für einen Server eine Seite an, zum Beispiel `DC01` oder `EX01`. Unter der Überschrift der Seite kannst du festhalten, was den Server ausmacht (Rolle, Standort, Wartungsfenster); die Einträge stehen darunter im Abschnitt **Logbuch**.

## Eintragen

Oben in der Übersicht wählst du den **Server**, die **Art** und schreibst los:

| Art          | Wofür                                     |
| ------------ | ----------------------------------------- |
| **Wartung**  | Updates, Neustarts, geplante Arbeiten     |
| **Änderung** | Konfiguration, neue Freigaben, Regeln     |
| **Störung**  | Ausfälle, Fehler, was dagegen getan wurde |
| **Notiz**    | Alles, was man sich merken sollte         |

**Enter** trägt den Eintrag mit Datum, Uhrzeit und deinem Namen ein. Wie bei Incidents gehen **Screenshots** mit **Strg + V**, **Dateien** (Logs, Exporte …) über die **Büroklammer** oder durch Hineinziehen, und **Aufzählungen** bleiben Aufzählungen. Dasselbe Eingabefeld steht auch oben auf jeder Server-Seite.

- **Später eingetragen?** Im Feld mit der Uhr neben **Eintragen** gibst du an, wann es passiert ist (leer: jetzt). Der Eintrag bekommt diese Zeit und den Hinweis „nachgetragen 09:25“.
- **Angefangen und kurz weg?** Ein begonnener Eintrag bleibt für jeden Server erhalten, auch mit Screenshots und Dateien, bis du ihn einträgst oder mit **×** verwirfst.

## Wiederkehrende Wartung

Was regelmäßig ansteht, planst du mit **Wartung planen…** (oben auf der Server-Seite oder in der Übersicht neben der Auswahl des Servers): die **Aufgabe**, **wie oft**, wann **das nächste Mal** und auf Wunsch **wer**. Folio schreibt sie in den Abschnitt **Wartung** der Server-Seite, über dem Logbuch:

```
## Wartung

- [ ] Windows-Updates einspielen @Chris monatlich bis 15.01.2027
- [ ] Zertifikat erneuern jährlich bis 01.03.2027
```

Ist sie erledigt, hakst du sie ab: auf der Server-Seite, in **Meine Aufgaben** oder in der Übersicht unter **Fällige Wartung** mit **Erledigt**. Die Aufgabe bekommt dann den nächsten Termin, und oben im Logbuch steht „Wartung: Windows-Updates einspielen“ mit Datum, Uhrzeit und deinem Namen. Eine einmalige Wartung verschwindet nach dem Abhaken aus der Liste.

**Fällige Wartung** in der Übersicht zeigt alles, was in den nächsten 14 Tagen ansteht, das Überfällige zuerst.

## Überblick

- Die **Server-Karten** zeigen jeden Server mit seinem letzten Eintrag und der Zahl der Einträge; ein Klick öffnet seine Seite.
- **Neueste Einträge** listet die letzten Einträge aller Server. Ein Klick öffnet die Server-Seite genau an diesem Eintrag.
- Für die Fehlersuche wählst du den **Zeitraum** (letzte 24 Stunden, 7 oder 30 Tage, alles), einen oder mehrere **Server** und die **Art**, zum Beispiel „Letzte 24 Stunden · Änderung · DC01 und DC02“: Was hat sich seit gestern geändert? Dabei durchsucht Folio den ganzen Zeitraum, nicht nur die neuesten Einträge.

> [!TIP]
> Ein Klick auf einen angehängten Log öffnet die Vorschau mit Suche, ohne dass ein Programm starten muss.
