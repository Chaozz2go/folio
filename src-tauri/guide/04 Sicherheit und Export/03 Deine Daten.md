# Deine Daten

Folio speichert alles als **ganz normale Dateien** auf deinem Rechner. Es gibt keine Cloud, kein Konto und keine Datenbank.

## So ist das Bücherregal aufgebaut

```
Bücherregal/
└── Willkommen bei Folio/          ← ein Buch ist ein Ordner
    ├── buch.json                  ← Titel, Farbe, Einband, Favorit, Lesezeichen
    ├── 01 Erste Schritte/         ← ein Kapitel ist ein Unterordner
    │   ├── 01 Startseite.md       ← eine Seite ist eine Markdown-Datei
    │   └── 02 Lesen und Bearbeiten.md
    ├── bilder/                    ← eingefügte Bilder
    └── dateien/                   ← Musik, Videos und andere Dateien
```

Du kannst jederzeit alles mit dem Explorer, einem Texteditor oder einem anderen Programm öffnen. Änderungen außerhalb von Folio erkennt die App sofort.

## Portabel

Folio läuft auf Wunsch komplett aus einem Ordner, zum Beispiel von einem USB-Stick. Dafür gibt es die portable Version: Liegt eine leere Datei `portable.txt` neben dem Programm, speichert Folio alles in diesem Ordner.

## Bücherregal-Ordner ändern

Unter **Einstellungen** → **Regal-Ordner ändern…** wählst du einen anderen Ordner, zum Beispiel einen, der mit OneDrive oder Nextcloud abgeglichen wird.

> [!WARNING]
> Öffne dasselbe Bücherregal nicht gleichzeitig auf zwei Rechnern und bearbeite dort dieselbe Seite. Folio merkt zwar Änderungen von außen und fragt nach, aber gleichzeitiges Schreiben kann trotzdem zu doppelten Fassungen führen.
