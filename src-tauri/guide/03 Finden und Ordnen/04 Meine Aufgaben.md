# Meine Aufgaben

Unter **Meine Aufgaben** in der Navigation sammelt Folio alle offenen Checkboxen, die für dich gedacht sind, aus allen Büchern, privat und im Team. Die Zahl daneben wird rot, wenn etwas heute fällig oder überfällig ist.

## Eine Aufgabe für jemanden

Nenne die Person mit `@` oder mit einem langen Strich am Ende:

```markdown
- [ ] Router im Keller tauschen @Chris
- [ ] Firewall-Regeln prüfen — Anna bis 15.12.2026
```

Beim Tippen von `@` schlägt Folio die Namen aller vor, die den Team-Ordner benutzen; Pfeiltasten und Enter übernehmen einen. Danach fragt ein kleines Fenster, ob daraus eine Aufgabe werden soll: mit **Aufgabe**, **Fällig am** und **Wiederholen**. **Als Aufgabe einfügen** schreibt die Zeile als Kästchen ins Buch (stand der Name schon in einem Kästchen, wird diese Zeile ergänzt), **Nur erwähnen** lässt es bei der Erwähnung.

Steht ein Datum dabei (`bis 15.12.2026` oder `bis 15.12.`), sortiert Folio danach: **Überfällig**, **Heute**, **Nächste 7 Tage**, **Später** und **Ohne Datum**. In deinen privaten Büchern erscheinen auch Aufgaben mit Datum, die niemanden nennen.

## Neue Aufgabe

Oben rechts unter **Meine Aufgaben** legt **Neue Aufgabe** eine Aufgabe an, ohne dass du ein Buch wählen oder Schreibregeln kennen musst: Aufgabe, **Für** (vorgegeben bist du), **Fällig am** und **Wiederholen**, dazu Privat oder Team. Unten im Formular steht, wie die Zeile im Buch aussehen wird. Sie landet auf der Seite „Aufgaben“, privat im Buch „Eingang“, im Team im Buch „Aufgaben“.

Beim Schreiben einer Seite öffnet `/` → **Aufgabe für jemanden …** dasselbe Formular und fügt die Aufgabe an der Stelle ein.

## Abgehakt verschwindet

Steht in einer Aufgabe jemand mit `@` (`- [ ] @Patrick Drucker tauschen`), verschwindet die Zeile beim Abhaken aus dem Buch, auf der Seite wie unter **Meine Aufgaben**. Aufgaben ohne `@`, etwa Checklisten oder Folgeaufgaben mit „— Name“, bleiben abgehakt stehen. Versehentlich abgehakt? Unter **Erledigt** holt **Wieder öffnen** sie zurück (siehe unten), im Editor geht auch `Strg + Z`.

## Erledigt

Was du abhakst, steht unten unter **Erledigt (12)**, zum Aufklappen: das Neueste oben, durchgestrichen, mit Buch, Seite und Zeitpunkt. So siehst du am Freitag noch, was du am Montag erledigt hast.

- **Wieder öffnen** holt eine versehentlich abgehakte Aufgabe zurück: Eine verschwundene Zeile kommt an ihre Stelle im Buch, ein abgehaktes Kästchen wird wieder offen.
- Das **×** nimmt einen Eintrag aus deiner Liste, **Liste leeren** alle. Die Bücher bleiben dabei, wie sie sind.
- Bei wiederkehrenden Aufgaben ist der nächste Termin schon wieder offen; der erledigte bleibt nur in der Liste stehen.
- Die Liste gehört dir allein; im Team hat jeder seine eigene.

## Erwähnungen

Erwähnt dich jemand mit `@Name` im Text einer Seite, in der Zeitlinie eines Incidents oder in einem Kommentar, steht das oben unter **Erwähnungen**, auch wenn es keine Aufgabe ist. Ein Klick öffnet die Seite, bei einem Kommentar gleich den Kommentar zum Antworten. **Gesehen** nimmt die Erwähnung aus der Liste. Eine Zeile im Text (etwa „@Chris mach das bitte“) hat vorne ein Kästchen: abgehakt verschwindet sie aus dem Buch. Neue Erwähnungen meldet Folio unten rechts mit einem kleinen Hinweis, auch wenn du dich selbst erwähnst.

## Erinnerung

Ist beim Start von Folio etwas heute fällig oder überfällig, erinnert dich unten rechts ein kleiner Hinweis daran, einmal am Tag. **Aufgaben ansehen** führt direkt zur Liste.

## Abhaken

Ein Klick auf das Kästchen hakt die Aufgabe direkt auf ihrer Seite ab. Ein Klick auf den Text öffnet die Seite genau an dieser Zeile und hebt sie kurz hervor, auch wenn sie im anderen Bereich liegt.

## Seiten prüfen

Anleitungen veralten still: ein neuer Server, ein geändertes Menü, ein anderer Ansprechpartner. Damit das auffällt, bekommt eine Seite ein **Prüfdatum**: Rechtsklick auf die Seite links in der Kapitelleiste → **Prüfdatum festlegen…**. Dort wählst du, wie oft sie durchgesehen werden soll (alle 3 oder 6 Monate, jährlich, alle 2 Jahre), und wer dafür **verantwortlich** ist.

Oben auf der Seite steht dann, bis wann sie geprüft werden sollte. Zwei Wochen vorher wird der Hinweis gelb, ab dem Tag selbst rot. Stimmt alles noch, klickst du auf **Geprüft**: Folio merkt sich Tag und Namen, und das nächste Prüfdatum rückt einen Rhythmus weiter.

Unter **Meine Aufgaben** stehen oben unter **Seiten prüfen** alle Seiten, die bald oder schon fällig sind und für die du verantwortlich bist (oder niemand). Ist eine überfällig, meldet sich auch die Glocke. Im Team sieht so jeder nur seine eigenen Seiten.

Gespeichert wird das oben in der Seite, lesbar auch ohne Folio:

```markdown
---
pruefen_alle: 6 Monate
pruefen_bis: 2027-06-10
verantwortlich: Chris
zuletzt_geprueft: 2026-12-10
geprueft_von: Chris
---
```

## Wiederkehrende Aufgaben

Steht am Ende der Aufgabe ein Rhythmus (dahinter darf nur noch das Datum oder die Person stehen), kommt sie nach dem Abhaken mit dem nächsten Termin direkt darunter wieder, egal ob du sie auf der Seite oder unter **Meine Aufgaben** abhakst:

```markdown
- [ ] Backup-Band wechseln jeden Montag bis 07.12.2026
- [ ] Logs prüfen täglich
- [ ] Zertifikate prüfen alle 3 Monate bis 15.01.2027
```

Folio versteht `täglich`, `wöchentlich`, `monatlich`, `jährlich`, `jeden Montag` (bis `jeden Sonntag`) und `alle 2 Tage`, `alle 2 Wochen`, `alle 3 Monate` oder `alle 2 Jahre`. Der neue Termin liegt nie in der Vergangenheit. Hat die Aufgabe noch kein Datum, bekommt die neue eines. Ein kleines 🔁 mit dem Rhythmus hinter der Aufgabe zeigt, dass Folio sie als wiederkehrend verstanden hat.

> [!TIP]
> Die Folgeaufgaben eines Incidents (`— Anna bis 15.12.2026`) landen so automatisch bei der genannten Person.
