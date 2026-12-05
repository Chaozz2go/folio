# Eingangsstempel für Akten-PDFs – Konzept (kurz)

## Warum
Eingegangene Post wird in Akten abgelegt; der Eingang soll wie auf Papier mit Datum gestempelt werden. Der Stempel muss beim Druck drauf sein und auch ohne Folio (Explorer, weitergeleitete PDF) sichtbar bleiben.

## Ansätze
- A) Nur in Folio speichern, beim Akten-Druck einsetzen – verworfen: ohne Folio fehlt der Stempel.
- B) Fest in die Datei schreiben – nicht rücknehmbar.
- **Gewählt: B mit aufbewahrtem Original.** Der Stempel wird in die PDF geschrieben; vor dem ersten Stempel legt Folio die unveränderte Datei unter `.buchapp/stempel/<Seiten-ID>/original.pdf` ab, dazu `stempel.json`. Ändern/Verschieben = Original nehmen und neu stempeln; Entfernen = Original zurücklegen. Die Ablage folgt Umbenennungen (wie Kommentare).

## Verhalten
- Nur bei PDF-Seiten in Akten (`kind == "akte"`): Button **Eingangsstempel** in der PDF-Leiste.
- Ohne Stempel: Klick → Platzieren (Fadenkreuz, Hinweis) → Klick auf die Stelle → Dialog: Datum (heute vorbelegt, änderbar), Name (vorbelegt mit dem eigenen) → **Stempeln**.
- Mit Stempel: Klick → Dialog mit Datum/Name, **Speichern**, **Woanders hinsetzen**, **Entfernen**.
- Aussehen: roter Rahmen, leicht schräg (8°), „EINGEGANGEN“, Datum TT.MM.JJJJ, Name; weiß hinterlegt, damit er auf Scans lesbar ist.
- Ein Stempel pro Dokument. Gedreht dargestellte Seiten: Stempel steht trotzdem aufrecht an der geklickten Stelle.
- Geschützte (verschlüsselte) PDFs: verständliche Fehlermeldung, nichts wird verändert.

## Dem Umsetzer überlassen
Stempelgröße, Schriftgrößen, Dialoglayout.
