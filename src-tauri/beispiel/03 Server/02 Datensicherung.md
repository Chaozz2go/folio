# Datensicherung

Jede Nacht um 22 Uhr sichert die Backup-Software den [Fileserver FS01](../03%20Server/01%20Fileserver%20FS01.md) auf das NAS, einmal pro Woche geht ein Band außer Haus. #backup #fs01

## Ablauf

```mermaid
flowchart LR
  FS01[FS01] -->|täglich 22 Uhr| NAS[(NAS)]
  NAS -->|montags| Band[Band]
  Band -->|Tresor| Bank[Bankschließfach]
```

## Regelmäßige Aufgaben

Steht am Ende einer Aufgabe ein Rhythmus, kommt sie nach dem Abhaken mit dem nächsten Termin wieder. Das kleine 🔁 dahinter zeigt, dass Folio sie verstanden hat. Der Strich mit Namen sagt, wer dran ist:

- [ ] Backup-Band wechseln jeden Montag — Jonas
- [ ] Sicherungsprotokoll durchsehen wöchentlich — Jonas
- [ ] Wiederherstellung einer Testdatei üben alle 3 Monate — Lena

> [!TIP]
> Hak zum Ausprobieren „Backup-Band wechseln“ ab: Die erledigte Zeile bleibt abgehakt stehen, und direkt darunter erscheint dieselbe Aufgabe mit dem Datum des nächsten Montags.

## Datei wiederherstellen

1. In der Backup-Software den Tag wählen.
2. Ordner suchen, Datei markieren.
3. **Wiederherstellen an anderem Ort** wählen, nie über das Original.
4. Dem Nutzer den Pfad nennen.

- [x] Anleitung geschrieben
- [x] Mit einer Testdatei geprüft
- [ ] Screenshots der Backup-Software ergänzen

> [!IMPORTANT]
> Eine Sicherung ist erst eine Sicherung, wenn die Wiederherstellung einmal geklappt hat. Deshalb steht die Übung oben als wiederkehrende Aufgabe.

> [!NOTE]
> Für Server gibt es in Folio auch eine eigene Buchart, das **Server-Logbuch**: eine Seite pro Server, Einträge mit Uhrzeit und Art, und **Wartung planen…** für Aufgaben wie diese, die sich beim Abhaken selbst ins Logbuch eintragen.
