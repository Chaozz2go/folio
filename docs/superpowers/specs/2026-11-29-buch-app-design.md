# Buch-App: Konzept

Stand: 29.11.2026

## 1. Idee und Warum

Eine Windows-Desktop-App, die wie ein Bücherregal funktioniert. Darin sammelst du Informationen, zum Beispiel Tutorials, Notizen oder Handbücher. Jedes Buch hat einen Namen und ein Cover und besteht aus **Kapiteln**, die **Seiten** enthalten. Seiten bearbeitest du wie in Word.

**Der wichtigste Grundsatz:** Deine Inhalte gehören dir, nicht der App. Alles liegt als ganz normale Ordner, Markdown-Textdateien, Bilder und PDFs auf der Festplatte. Auch ohne die App, mit jedem Editor oder dem Explorer, kommst du an alles heran.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Ein Regal mit Büchern, jedes mit Namen und Cover (eigenes Bild oder automatisch erzeugt)
- Drei Ebenen: Buch → Kapitel → Seite
- Ein Editor, der sich wie Word anfühlt, mit Bildern
- PDFs als Seiten in einem Buch: anzeigen, durchsuchbar machen und optional in Text umwandeln
- Volltextsuche über alle Bücher, einschließlich PDFs
- Automatisches Speichern

**Nicht-Ziele (vorerst)**
- Handy-App. Die Tür bleibt aber offen (siehe Abschnitt 8)
- Eingebaute Synchronisierung. Wer will, legt den Regal-Ordner in OneDrive
- Unterkapitel oder tiefere Verschachtelung
- Freies Layout wie in Word: Schriftarten, Farben, Textboxen, Seitenumbrüche
- Export nach Word oder PDF, Versionsverlauf, Zusammenarbeit mit anderen

**Anti-Ziele (auf keinen Fall)**
- Ein eigenes Dateiformat oder eine Datenbank, ohne die die Inhalte nicht lesbar sind
- Datenverlust, etwa durch einen Absturz, durch gleichzeitiges Bearbeiten außerhalb der App oder durch versehentliches Löschen
- Inhalte, die nur in der App sichtbar sind

## 3. Wie die Dateien aussehen

```
Bücherregal/                      ← Ordner, den du beim ersten Start wählst
  .buchapp/                       ← versteckt: nur Cache (Suchindex, PDF-Texte), jederzeit löschbar
  Rust Grundlagen/
    buch.json                     ← { "titel": "Rust Grundlagen", "farbe": "#c0392b" }
    cover.jpg                     ← optional
    bilder/
      installer.png
    01 Einstieg/
      01 Installation.md
      02 Erstes Programm.md
    02 Variablen/
      01 let und mut.md
      02 Rust-Spickzettel.pdf
```

- **Buch** = Ordner. Der Anzeigename steht in `buch.json`, weil Windows manche Zeichen wie `:` oder `?` in Ordnernamen verbietet. Der Ordnername ist eine bereinigte Fassung des Titels.
- **Kapitel** = Unterordner, **Seite** = `.md`- oder `.pdf`-Datei. Die Nummer vorne im Namen legt die Reihenfolge fest. Der Name ohne Nummer ist der angezeigte Titel. Wird ein Titel umbenannt, wird auch die Datei umbenannt.
- **Bilder** liegen pro Buch in `bilder/` und werden relativ verlinkt: `![Installer](../bilder/installer.png)`. Weil alle Seiten gleich tief liegen, funktioniert der Link auch dann weiter, wenn eine Seite in ein anderes Kapitel verschoben wird.
- **Markdown-Dialekt:** GitHub-Markdown, also mit Tabellen, Checkboxen und Code-Blöcken. Unterstreichen wird als `<u>…</u>` gespeichert.
- Ordner und Dateien, die die App nicht kennt, werden ignoriert und nie angefasst.

## 4. Oberfläche

**Regal (Startansicht)**
- Ein schlichtes Raster aus Büchern ohne Regalbretter. Die Bücher sehen aus wie Bücher: Buchrücken-Schatten, Titel und Kapitelanzahl auf dem Cover.
- Bei einem eigenen Cover-Bild liegt unten ein dunkler Verlauf, damit der Titel lesbar bleibt.
- Ohne eigenes Cover erzeugt die App ein Cover aus Titel und Farbe. Die Farbe kannst du ändern.
- Ein „+“-Buch zum Anlegen. Per Rechtsklick kannst du umbenennen, das Cover ändern, das Buch im Explorer öffnen oder es löschen.
- Oben stehen der Name des Regals und das Suchfeld.

**Im Buch**
- Links eine Seitenleiste: zurück zum Regal, das Buch mit Mini-Cover, Kapitel mit ihren Seiten und „+ Kapitel“ / „+ Seite“. PDF-Seiten haben ein 📄-Symbol.
- Kapitel und Seiten sortierst du per Drag & Drop, auch kapitelübergreifend.
- Oben eine Werkzeugleiste wie in Word: Überschrift 1–3 / Text, fett, kursiv, unterstrichen, durchgestrichen, Aufzählung, nummerierte Liste, Checkbox-Liste, Zitat, Bild, Tabelle, Code-Block, Link.
- **Papierseite:** ein weißes Blatt auf grauem Hintergrund, mittig. Das Blatt wächst mit dem Inhalt mit, es gibt keine Seitenumbrüche.
- Die üblichen Word-Tastenkürzel (Strg+B/I/U, Strg+Z/Y). Markdown-Kürzel gehen zusätzlich: `# ` wird zur Überschrift, `- ` zur Liste.
- Bilder fügst du per Einfügen (Strg+V), Drag & Drop oder über den Bild-Knopf ein. Die Datei landet automatisch in `bilder/`.

**PDF-Seite**
- Die PDF wird direkt in der App angezeigt.
- Ein Knopf „Als Text übernehmen“ erzeugt daneben eine neue `.md`-Seite mit dem herausgelösten Text. Die PDF bleibt erhalten.
- Eine PDF kommt per Drag & Drop in die Seitenleiste oder über „+ Seite → PDF importieren“ ins Buch.

**Suche**
- Ein Suchfeld im Regal und Strg+K überall.
- Durchsucht werden Buchtitel, Seitentitel, Seiteninhalte und PDF-Texte.
- Die Trefferliste zeigt Buch › Kapitel › Seite und einen Textausschnitt mit markiertem Suchbegriff. Ein Klick öffnet die Seite.

## 5. Verhalten und Sicherheit

- **Automatisch speichern:** etwa eine Sekunde nach der letzten Eingabe und beim Seitenwechsel. Geschrieben wird zuerst in eine temporäre Datei, die dann umbenannt wird. So gibt es bei einem Absturz keine halben Dateien.
- **Änderungen außerhalb der App:** Die App beobachtet den Regal-Ordner und lädt geänderte Dateien neu. Wurde die gerade offene Seite außerhalb geändert und hast du noch ungespeicherte Änderungen, fragt die App, welche Fassung bleiben soll. Nie wird still überschrieben.
- **Löschen:** Bücher, Kapitel und Seiten wandern in den Windows-Papierkorb. Nichts wird endgültig gelöscht.
- **Erster Start:** Du wählst den Regal-Ordner oder legst einen neuen an. Die App merkt sich den Ort, in den Einstellungen lässt er sich ändern.

## 6. Ansätze

| Ansatz | Vorteile | Nachteile |
|---|---|---|
| **Tauri 2 (gewählt)** | Echte Windows-App, klein (~10 MB) und sparsam. Tauri 2 kann auch Android/iOS bauen. | Einmalig muss die Rust-Toolchain installiert werden |
| Electron | Am einfachsten einzurichten und sehr bewährt | Groß (~150 MB) und speicherhungrig. Für das Handy müsste die Hülle getauscht werden |
| Lokale Web-App im Browser | Das Handy könnte übers WLAN zugreifen | Keine eigene App, das Hintergrundprogramm muss immer laufen |

Gewählt hast du **Tauri**, weil es sich am meisten nach einer richtigen App anfühlt und den Weg zum Handy am weitesten offen hält.

## 7. Technische Entscheidungen (meine Wahl, korrigierbar)

- **Oberfläche:** React + TypeScript + Vite
- **Editor:** TipTap (auf Basis von ProseMirror), Ein- und Ausgabe als Markdown. Eine Seite, die die App öffnet und unverändert speichert, darf sich nicht verändern. Dafür gibt es Tests mit typischen Markdown-Dateien.
- **PDF-Anzeige und Textauszug:** pdf.js. Der Text wird beim Import und beim Start (falls nötig) herausgelöst und in `.buchapp/` zwischengespeichert. Eingescannte PDFs ohne Text bleiben vorerst ohne Suchtreffer, Texterkennung (OCR) kommt später.
- **Rust-Backend:** Dateien lesen und schreiben, Ordner beobachten, Papierkorb, Suchindex im Speicher. Eine einfache Volltextsuche reicht für tausende Seiten. Erst wenn sie zu langsam wird, kommt eine Suchbibliothek wie tantivy.
- **Code-Aufteilung:** Alle Dateizugriffe der Oberfläche laufen über eine kleine Schnittstelle, keine Windows-Annahmen in der Oberfläche. Das hält den Weg zum Handy offen.

## 8. Später denkbar

Handy-App über Tauri Mobile mit dem Regal-Ordner in OneDrive, Texterkennung für eingescannte PDFs, Export eines Buchs als PDF, Tags, Dark Mode.

## 9. Offen für den Umsetzer

Feinheiten am Design (Abstände, Farbpalette, Schrift), die genaue Form der Seitenleiste, Fehlermeldungen und das Verhalten bei sehr großen PDFs.
