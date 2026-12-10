# Deine Daten

Folio speichert alles als **ganz normale Dateien** auf deinem Rechner. Es gibt keine Cloud, kein Konto und keine Datenbank.

## So ist das Bücherregal aufgebaut

```
Bücherregal/
├── 2025/                          ← ein Regal ist ein Ordner mit Büchern darin
│   └── Akte A/
└── Willkommen bei Folio/          ← ein Buch ist ein Ordner
    ├── buch.json                  ← Titel, Farbe, Einband, Favorit, Lesezeichen
    ├── 01 Erste Schritte/         ← ein Kapitel ist ein Unterordner
    │   ├── 01 Startseite.md       ← eine Seite ist eine Markdown-Datei
    │   └── 02 Lesen und Bearbeiten.md
    ├── bilder/                    ← eingefügte Bilder
    └── dateien/                   ← Musik, Videos und andere Dateien
```

Daneben liegt der versteckte Ordner `.buchapp`. Darin merkt sich Folio, was nicht in die Seiten selbst gehört: frühere Fassungen (`verlauf`), Seitenvorlagen (`vorlagen`), Kommentare (`kommentare`) und im Team-Ordner die Sperren (`sperren`) und wer was geändert hat (`aenderungen`). Auch das sind normale Textdateien.

Über Folio abgelegte Dateien (Excel, ZIP …) liegen ebenfalls im Kapitelordner, mit einer Nummer vorne: `03 Lizenzen.xlsx`. Dateien, die du selbst mit dem Explorer in einen Kapitelordner kopierst, zeigt Folio nicht an und fasst sie auch nie an; leg sie lieber über Folio ab.

Du kannst jederzeit alles mit dem Explorer, einem Texteditor oder einem anderen Programm öffnen. Änderungen außerhalb von Folio erkennt die App sofort.

## Portabel

Folio läuft auf Wunsch komplett aus einem Ordner, zum Beispiel von einem USB-Stick. Dafür gibt es die portable Version: Liegt eine leere Datei `portable.txt` neben dem Programm, speichert Folio alles in diesem Ordner.

## Neue Versionen

Welche Version du hast, steht unter **Einstellungen → Allgemein → Neue Versionen**, zum Beispiel „Installiert ist Folio 1.3.0“. Das hilft, wenn du jemandem ein Problem beschreibst.

Unter **Einstellungen → Allgemein → Neue Versionen** kannst du einschalten, dass Folio nach neueren Versionen sucht (von Haus aus ist das aus). Gibt es dann eine neuere Folio-Version, meldet das die **Glocke** oben rechts. Ein Klick öffnet die Download-Seite. Deine Bücher und Einstellungen bleiben beim Aktualisieren, wo sie sind. Folio schaut dafür beim Start und einmal am Tag bei GitHub nach; ohne Internet bleibt es einfach still.

## Bücherregal-Ordner ändern

Unter **Einstellungen** → **Regal-Ordner ändern…** (oder im **Einrichtungsassistenten** unter **Einstellungen → Einrichtung**) wählst du einen anderen Ordner, zum Beispiel einen, der mit OneDrive oder Nextcloud abgeglichen wird.

> [!WARNING]
> Teile nicht deinen eigenen Regal-Ordner mit anderen (etwa über ein Netzlaufwerk). Für gemeinsame Bücher gibt es den [Team-Ordner](../05%20Zusammenarbeit/01%20Team-Ordner.md): Dort sperrt Folio Seiten beim Bearbeiten, damit sich niemand gegenseitig überschreibt.
