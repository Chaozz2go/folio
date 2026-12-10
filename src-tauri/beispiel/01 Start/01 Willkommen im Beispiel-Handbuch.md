# Willkommen im Beispiel-Handbuch

Dieses Buch ist ein kleines **IT-Handbuch einer erfundenen Firma**, so wie es nach ein paar Wochen mit Folio aussehen könnte. Hier ist alles schon eingebaut und greift ineinander: Seiten verweisen aufeinander, Aufgaben nennen Personen, Tabellen, Code und Diagramme stehen mitten im Text, und ein Anhang liegt bereit. #beispiel

> [!TIP]
> Klick dich einfach durch. Alles darf geändert, umbenannt, verschoben und gelöscht werden. Unter **Verlauf** findest du jede frühere Fassung, und gelöschte Seiten liegen 30 Tage im **Papierkorb**.

## Was wo steht

| Seite                                                                                | Zeigt dir                                                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| [Ansprechpartner](../01%20Start/02%20Ansprechpartner.md)                             | Tabelle, Erwähnungen mit `@Name`                              |
| [Netzwerkplan](../02%20Netzwerk/01%20Netzwerkplan.md)                                | Diagramm aus Text, Bild, Verweise                             |
| [VPN einrichten](../02%20Netzwerk/02%20VPN%20einrichten.md)                          | Schritt-für-Schritt-Anleitung, Code, Hinweisboxen, Prüfdatum  |
| [Fileserver FS01](../03%20Server/01%20Fileserver%20FS01.md)                          | Steckbrief als Tabelle, Anhang mit Vorschau, Schlagwörter     |
| [Datensicherung](../03%20Server/02%20Datensicherung.md)                              | Checkliste, wiederkehrende Aufgaben, Ablauf als Diagramm      |
| [Runbook VPN-Ausfall](../04%20Störungen/01%20Runbook%20VPN-Ausfall.md)               | Runbook für Incidents, mit Platzhaltern                       |
| [Offene Punkte](../04%20Störungen/02%20Offene%20Punkte.md)                           | Aufgaben für andere, mit Fälligkeit                           |
| [Übungen](../05%20Zum%20Ausprobieren/01%20Übungen.md)                                | Kleine Aufgaben, um Folio selbst auszuprobieren               |
| [Vorlage Serverwartung](../05%20Zum%20Ausprobieren/02%20Vorlage%20Serverwartung.md)  | Eine Seite, die du als Vorlage mit `{{Server}}` speichern kannst |

Im Kapitel **Netzwerk** steht außerdem die Datei **Router-Konfiguration.txt**. Sie liegt als ganz normale Datei im Kapitel und zeigt sich mit einem Klick als Vorschau.

## So hängt alles zusammen

```mermaid
flowchart LR
  W[Willkommen] --> N[Netzwerkplan]
  N --> V[VPN einrichten]
  V --> R[Runbook VPN-Ausfall]
  N --> F[Fileserver FS01]
  F --> D[Datensicherung]
  R --> O[Offene Punkte]
  D --> O
```

Jeder Pfeil ist ein echter Verweis. Öffne eine der Seiten und schau rechts in der Seitenleiste unter **Backlinks**: Dort steht, welche Seiten auf sie zeigen.

> [!NOTE]
> Die Personen in diesem Buch (Mia, Jonas und Lena) sind erfunden. Ihre Aufgaben erscheinen deshalb nicht unter deinen **Meine Aufgaben**. Wie du eine Aufgabe für dich selbst anlegst, steht unter [Übungen](../05%20Zum%20Ausprobieren/01%20Übungen.md).
