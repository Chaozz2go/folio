# Folio

**Folio ist ein digitales Bücherregal für deine eigenen Texte, Anleitungen, Bilder, PDFs und Medien, für dich allein oder gemeinsam im Team.**
Du legst Bücher an, teilst sie in Kapitel und Seiten und schreibst darin wie auf Papier.
Alles bleibt als ganz normale Dateien auf deinem Rechner oder im Team-Ordner. Es gibt keine Cloud, kein Konto und keine Datenbank.

Folio läuft unter **Windows** und **Linux**.

➡️ **[Zum Download (neueste Version)](../../releases/latest)**

![Das Bücherregal von Folio](docs/screenshots/regal.png)

---

## So sieht Folio aus

| | |
|---|---|
| ![Eine Seite im Lesemodus mit Diagramm, Hinweisbox, Gliederung und Backlinks](docs/screenshots/buch.png) | ![Bearbeiten mit Werkzeugleiste, Codeblock und dem /-Menü](docs/screenshots/bearbeiten.png) |
| **Lesen:** Kapitel links, Gliederung und Backlinks rechts, Diagramme direkt im Text. | **Bearbeiten:** Werkzeugleiste, farbige Codeblöcke und das `/`-Menü. |
| ![Volltextsuche über alle Bücher](docs/screenshots/suche.png) | ![Folio im dunklen Modus](docs/screenshots/dunkel.png) |
| **Suche:** `Strg + K` durchsucht alle Bücher auf einmal. | **Dunkler Modus:** wahlweise automatisch wie das System. |

### Im Team und bei Störungen

| | |
|---|---|
| ![Das Team-Regal mit „Neu im Team“](docs/screenshots/team.png) | ![Meine Aufgaben, nach Fälligkeit sortiert](docs/screenshots/aufgaben.png) |
| **Team-Regal:** gemeinsame Bücher, „Neu im Team“ und ein Punkt an Büchern mit Neuem. | **Meine Aufgaben:** alles, was dich nennt, aus allen Büchern. |
| ![Die Übersicht eines Incident-Buchs als Tafel](docs/screenshots/incidents.png) | ![Ein Incident mit Phase, Rollen, Runbooks und Zeitlinie](docs/screenshots/incident.png) |
| **Incident-Buch:** Tafel nach Phasen, Monatszahlen, offene Folgeaufgaben. | **Ein Incident:** Phase, Rollen, Runbooks und eine farbige Zeitlinie. |
| ![Kommentare am Rand einer Seite](docs/screenshots/kommentare.png) | |
| **Kommentare:** Textstelle markieren und kommentieren, ohne die Seite zu sperren. | |

<sub>Die Bilder zeigen Beispielbücher.</sub>

---

## Was Folio kann

> Beim ersten Start liegt das Buch **„Willkommen bei Folio“** im Regal: eine Startseite mit allen Funktionen und je einer Seite zum Ausprobieren. Unter **Einstellungen → Einführungsbuch anlegen** holst du es jederzeit neu.

### Lesen und Schreiben

- **Durchblättern wie ein Buch:** Am Ende einer Seite weiterscrollen öffnet die nächste (Text, PDF, Datei – in Kapitelreihenfolge), die Nachbarseiten sind schon vorgeladen.
- **Tabs nur auf Wunsch:** Alles öffnet im selben Fenster; neue Tabs per Strg-/Mausrad-Klick oder „In neuem Tab öffnen“. Verweise in andere Bücher und Runbooks aus Incidents öffnen einen Tab, Tabs wechseln wie im Browser, zwei lassen sich nebeneinander zeigen.
- **Im Explorer öffnen:** Buchordner, Kapitel oder Seite direkt im Datei-Explorer zeigen.
- **Lesemodus:** Bücher öffnen sich zum Lesen. Erst **Bearbeiten** (oder `Strg + E`) erlaubt Änderungen, **Fertig** beendet sie. Folio speichert automatisch.
- **Schreiben wie auf Papier:** Überschriften, Listen, Checklisten, Tabellen (Zeilen und Spalten per Werkzeugleiste), Zitate und Code.
- **Codeblöcke** mit Sprachauswahl, farbiger Hervorhebung, Zeilennummern und Kopieren-Knopf.
- **`/`-Menü** für Überschriften, Listen, Code, Tabellen, Hinweisboxen und Diagramme.
- **Hinweisboxen** (Hinweis, Tipp, Wichtig, Warnung, Achtung), gespeichert wie auf GitHub: `> [!WARNING]`.
- **Diagramme aus Text** (Mermaid): Abläufe, Netzwerkpläne, Zeitleisten.
- **Bilder** einfügen und mit der Maus verkleinern, **Audio und Video** abspielen, **Dateien** anhängen.
- **Verweise** mit `[[` auf andere Seiten; jede Seite zeigt, wo sie erwähnt wird (Backlinks).
- **Suchen und Ersetzen** in der Seite (`Strg + F` / `Strg + H`), **Rechtschreibprüfung** (abschaltbar).
- **Seitenleiste** mit Gliederung, Wortzahl und Lesezeit, Backlinks, Versionen und Kommentaren.
- **Schriftgröße** mit `Strg + Mausrad`, **Fokusmodus**, **heller und dunkler Modus**.

### Ordnen und Finden

- **Startseite:** Begrüßung, Weiterlesen, Meine Aufgaben, Zuletzt bearbeitet, aktive Incidents, Team-Aktivität und Meine Bücher – nur aus echten Daten.
- **Incidents-Übersicht** über alle Incident-Bücher (Kennzahlen, offene Incidents mit Filtern, Timeline, Status, Priorität, passende Runbooks) und **Team-Übersicht** (Mitglieder, wer gerade bearbeitet, Aktivität, Aufgaben, Kommentare).
- **Bücherregal:** Einbände mit Symbol, Untertitel und Motiv oder eigenem Titelbild, Regale als Reiter, Suche und Sortierung; dazu „Favoriten“ (auch als Liste in der Navigation). Ein Regal ist ein echter Ordner (z. B. eines pro Jahr), im Explorer sieht es also genauso aus. Jedes Buch steht in einem Regal, ohne Wahl im Standard-Regal **Allgemein**.
- **Kapitel und Seiten** anlegen, umbenennen, per Drag & Drop sortieren und samt Bildern in ein anderes Buch verschieben. Gelöschtes holt **Rückgängig** ein paar Sekunden lang zurück.
- **Volltextsuche** über alle Bücher, auch in PDFs: findet ganze Sätze, verzeiht Tippfehler und springt genau zur Fundstelle.
- **Meine Aufgaben:** alle offenen Checkboxen, die dich nennen (`@Name` oder `— Name bis 15.12.2026`), aus allen Büchern, nach Fälligkeit sortiert und direkt abhakbar. Dazu **Erwähnungen** (`@Name` im Text, in Zeitlinien und Kommentaren) mit Hinweis, sobald jemand dich erwähnt. Beim Start erinnert Folio an Fälliges.
- **Schnellnotiz:** `Strg + Alt + N` öffnet die Notizseite des Tages im eigenen Buch „Eingang“ und setzt eine Überschrift mit der Uhrzeit.
- **Seitenvorlagen:** Vorlagen direkt unter „Vorlagen“ anlegen und bearbeiten oder eine Seite als Vorlage speichern, dann neue Seiten daraus anlegen.
- **Beliebige Dateien ablegen:** Excel, ZIP, Bilder, Skripte … auf ein Kapitel ziehen. Sie liegen im Kapitelordner, stehen in der Kapitelleiste wie Seiten, zeigen eine Vorschau (Bilder, Medien, Text) und öffnen sich mit ihrem Programm.
- **Import:** PDFs (lesen, durchsuchen, auf Wunsch als Textseite übernehmen) und **Word-Dateien** (.docx, mit Überschriften, Listen, Tabellen und Bildern).

### Im Team

- Jeder hat Folio auf seinem Rechner; dazu kommt ein gemeinsamer **Team-Ordner**, z. B. auf einem Netzlaufwerk. Oben links wechselst du zwischen **Privat** und **Team**.
- **Sperren:** Wer eine Team-Seite bearbeitet, sperrt sie für die anderen („Anna bearbeitet diese Seite seit 14:02 Uhr“). Nach 15 Minuten ohne Eingabe endet das Bearbeiten von selbst, abgestürzte Rechner geben ihre Sperren nach zwei Minuten frei, und im Notfall lässt sich eine Sperre aufheben.
- **Neu im Team:** was die anderen zuletzt angelegt, geändert oder kommentiert haben.
- **Kommentare am Rand:** Textstelle markieren und per Rechtsklick kommentieren, antworten, erledigen, ohne die Seite zu sperren.
- **Rückfragen vor dem Entfernen:** Löschen und Entfernen (Seiten, Bücher, Kommentare, Vorlagen, Regale, Runbook-Markierung) fragt immer nach.
- **Warnung bei Passwörtern:** Sieht etwas im Team-Bereich nach einem Passwort oder Schlüssel aus, weist Folio darauf hin.
- Nur-Lese-Freigaben werden erkannt; eine Warnung erscheint, wenn im Team-Ordner schon eine neuere Folio-Version benutzt wurde.
- Dein Name und der Team-Ordner stehen unter **Einstellungen**.

### Incident-Buch

- Störungen mit fortlaufender Nummer, Priorität (P1–P4) und Phasen: Untersuchen → Beobachten → Nachbereitung → Abgeschlossen. „Dienst wiederhergestellt“ merkt sich die Uhrzeit für die Ausfalldauer.
- Rollen **Leitung**, **Technik** und **Kommunikation** („Ich übernehme“).
- **Checklisten je Priorität** und eine **Systemliste**, gepflegt als normale Seiten im Kapitel „Vorgaben“.
- **Runbooks:** Jede Seite, z. B. im IT-Handbuch, lässt sich als Runbook für bestimmte Systeme markieren. Ein Incident mit diesen Systemen zeigt es von selbst an, weitere wählst du aus einer durchsuchbaren Liste; **Checkliste übernehmen** trägt die Prüfschritte unter „Maßnahmen“ ein. Fehlt eins, bietet der Incident „anlegen“ an. In der Nachbereitung fragt Folio, ob das Runbook funktioniert hat: „Im Einsatz geprüft am …“ im Runbook, oder eine Folgeaufgabe zur Korrektur.
- **Zeitlinie** mit farbigen Arten (Beobachtung, Maßnahme, Entscheidung, Kommunikation), wichtigen und ausgeblendeten Einträgen, mehrzeilig und mit Screenshots (Strg+V). Einträge gehen auch, während jemand anderes den Incident bearbeitet.
- **Statusmeldung** zum Kopieren, **Folgeaufgaben** mit Person und Datum.
- Übersicht als **Tafel** oder Liste, mit Monatszahlen und allen offenen Folgeaufgaben; **Bericht** als PDF oder Word.

### Akten

- Neue Buchart **Akte**, z. B. für BAföG-Akten: Dateien aus Scanner oder Mail hineinziehen oder mit dem Explorer in den Akten-Ordner kopieren.
- **Zuordnen** mit Vorschau und Auswahlfeld; Folio benennt die Datei nach der **Dokumentliste** (eine Tabelle auf einer Folio-Seite) und sortiert sie an ihren Platz.
- **Akte drucken:** die gewählten Dokumente als eine PDF in fester Reihenfolge, geöffnet im PDF-Programm.
- Vorhandene Ordner `Jahr/Person/*.pdf` lassen sich mit einem Klick als Akten übernehmen.

### Sicherheit und Export

- **Export:** ein Buch, Kapitel oder eine Seite als **PDF** oder **Word (.docx)**.
- **Einrichtungsassistent** beim ersten Start: Name, Bücherregal, Backup-Ordner und optional der Team-Ordner. Unter Einstellungen jederzeit wieder aufrufbar.
- **Tägliche Sicherung** als ZIP in einen Ordner deiner Wahl (z. B. USB-Stick oder OneDrive), die letzten 14 bleiben (im Team macht sie nur ein Rechner pro Tag). Ein Hinweis meldet sich, wenn die letzte Sicherung zu alt oder der Ordner nicht erreichbar ist. **Sicherung einspielen** holt das ganze Regal zurück; der Stand davor wird vorher selbst gesichert.
- **Protokoll** unter Einstellungen: wer wann was gemacht hat (angelegt, geändert, verschoben, gelöscht …), filterbar nach Person, Zeitraum und Stichwort.
- **Einstellungen** gegliedert in Allgemein, Bücherregale, Sicherungen, Protokoll und Tastenkürzel.
- **Verlauf** pro Seite: wer zuletzt geändert hat (auch in privaten Büchern), frühere Fassungen mit Autor ansehen, mit der jetzigen vergleichen und wiederherstellen.
- **Portabel:** Folio läuft auf Wunsch komplett aus einem Ordner, z. B. von einem USB-Stick.

### Deine Daten gehören dir

Ein Buch ist ein Ordner, ein Kapitel ein Unterordner und eine Seite eine Markdown-Datei (`.md`).
Bilder, PDFs und Anhänge liegen daneben. Auch Favoriten, Lesezeichen und die Gestaltung des Einbands
stehen in der `buch.json` des Buchs, wandern also mit in Sicherungen und auf andere Rechner. Du kannst alles jederzeit mit dem Explorer,
einem Texteditor oder einem anderen Programm öffnen. Folio sperrt nichts ein.
Was nicht in die Seiten gehört (Verlauf, Vorlagen, Kommentare, im Team-Ordner Sperren und Änderungen), liegt als Textdateien im versteckten Ordner `.buchapp`.

```
Bücherregal/
├── 2025/                 ← ein Regal (Ordner mit Büchern)
│   └── Akte A/
└── Allgemein/            ← das Standard-Regal
    └── Mein Buch/
        ├── buch.json
        ├── 01 Erstes Kapitel/
        │   ├── 01 Einleitung.md
        │   └── 02 Skript.pdf
        ├── bilder/
        └── dateien/
```

---

## Download: Welche Datei brauche ich?

Alle Dateien findest du unter **[Releases](../../releases/latest)**.

| System | Datei | Wofür |
|---|---|---|
| Windows | `Folio_x.y.z_x64-setup.exe` | **Empfohlen.** Normaler Installer mit Startmenü-Eintrag. |
| Windows | `Folio_x.y.z_x64_en-US.msi` | Installer für Firmen-PCs und automatische Verteilung. |
| Windows | `Folio_x.y.z_portable.zip` | Ohne Installation, alles in einem Ordner (USB-Stick). |
| Linux | `Folio_x.y.z_amd64.AppImage` | Läuft auf fast jedem Linux, ohne Installation. |
| Linux | `Folio_x.y.z_amd64.deb` | Installation auf Ubuntu, Debian, Linux Mint usw. |

---

## Installation

### Windows: Installer (empfohlen)

1. `Folio_x.y.z_x64-setup.exe` herunterladen und doppelklicken.
2. Den Schritten folgen. Danach steht Folio im Startmenü.
3. Beim ersten Start wählst du, wo dein Bücherregal liegen soll.

> **„Der Computer wurde durch Windows geschützt“?**
> Folio ist nicht mit einem kostenpflichtigen Zertifikat signiert. Deshalb warnt Windows bei neuen Programmen.
> Klicke auf **„Weitere Informationen“** und dann auf **„Trotzdem ausführen“**.

Die `.msi`-Datei funktioniert genauso. Sie ist vor allem für Administratoren gedacht.

### Windows: Portabel (ohne Installation)

1. `Folio_x.y.z_portable.zip` herunterladen.
2. Rechtsklick → **„Alle extrahieren…“** und einen Ordner wählen, z. B. auf einem USB-Stick.
3. `Folio.exe` im entpackten Ordner starten.

Im Ordner liegt eine leere Datei `portable.txt`. Solange sie da ist, speichert Folio alles
direkt in diesem Ordner: das `Bücherregal`, die Einstellungen und die Sicherungen.
Du kannst den ganzen Ordner verschieben oder auf einen anderen PC mitnehmen.

**Aktualisieren:** Folio schließen und nur die `Folio.exe` durch die neue ersetzen. Deine Bücher bleiben erhalten.

### Linux: AppImage

1. `Folio_x.y.z_amd64.AppImage` herunterladen.
2. Ausführbar machen, entweder im Dateimanager per Rechtsklick → Eigenschaften → „Als Programm ausführen“ oder im Terminal:
   ```bash
   chmod +x Folio_*_amd64.AppImage
   ```
3. Doppelklick auf die Datei, oder im Terminal `./Folio_*_amd64.AppImage`.

**Portabel:** Lege eine leere Datei `portable.txt` in denselben Ordner wie die AppImage.
Dann landen Bücherregal, Einstellungen und Sicherungen direkt neben der AppImage-Datei.

> Startet die AppImage nicht, fehlt manchen Systemen FUSE. Unter Ubuntu installierst du es mit
> `sudo apt install libfuse2`. Alternativ startest du die AppImage so:
> `APPIMAGE_EXTRACT_AND_RUN=1 ./Folio_*_amd64.AppImage`

### Linux: .deb-Paket (Ubuntu, Debian, Mint …)

```bash
sudo apt install ./Folio_*_amd64.deb
```

Danach steht Folio im Anwendungsmenü. Zum Entfernen: `sudo apt remove folio`.

> Siehst du Kästchen statt Symbolen (🔍 💾), fehlt eine Emoji-Schrift:
> `sudo apt install fonts-noto-color-emoji`

### macOS

Eine Mac-Version gibt es derzeit nicht.

---

## Tipps

- **Suche:** `Strg + K` oder oben auf „In allen Büchern suchen …“ klicken; `Strg + F` sucht nur in der offenen Seite.
- **Verweis einfügen:** In einer Seite `[[` tippen. Ein Verweis öffnet sich beim Lesen mit einem Klick, beim Bearbeiten mit `Strg + Klick`.
- **Sicherungen** liegen im Ordner `<Regalname> Sicherungen` neben deinem Bücherregal, oder in dem Ordner, den du unter „Einstellungen → Sicherungen“ gewählt hast.
  Dort findest du auch „Jetzt sichern“, „Sicherungen öffnen“ und „Sicherung einspielen…“.
- **Frühere Fassungen** einer Seite: Knopf „🕘 Verlauf“ in der Werkzeugleiste.
- **Team einrichten:** Alle tragen unter **Einstellungen** denselben Team-Ordner ein (z. B. `\\server\freigabe\Folio`) und ihren Namen. Teilt nicht euren eigenen Regal-Ordner, sonst fehlen die Sperren.
- **Aufgaben verteilen:** `- [ ] Router tauschen — Anna bis 15.12.2026` erscheint bei Anna unter „Meine Aufgaben“.

---

## Selbst bauen (für Entwickler)

Folio ist mit [Tauri 2](https://tauri.app) (Rust) und React + TypeScript gebaut.

Voraussetzungen: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) und die
[Tauri-Voraussetzungen](https://tauri.app/start/prerequisites/) für dein System.

```bash
npm ci
npm run tauri dev      # Entwicklungsmodus
npm test               # Tests der Oberfläche
cd src-tauri && cargo test --lib   # Tests des Rust-Teils
npx tauri build        # Installer und Programm bauen
```

Die Linux-Pakete lassen sich unter Windows über WSL (Ubuntu) bauen: `wsl -e bash scripts/build-linux.sh`.
Welche Pakete dafür nötig sind, steht oben im Skript.

### Neue Version veröffentlichen

GitHub baut alle Varianten (Windows-Installer, MSI, portable ZIP, AppImage, .deb) automatisch:

1. Versionsnummer in `package.json`, `src-tauri/tauri.conf.json` und `src-tauri/Cargo.toml` erhöhen
   (dann `npm install` und `cargo check` im Ordner `src-tauri`, damit die Lock-Dateien mitziehen).
2. Committen, pushen und ein passendes Tag pushen:
   ```bash
   git tag v0.3.0
   git push origin main v0.3.0
   ```
3. Unter **Actions** läuft der Workflow „Release“ (ca. 15–20 Minuten).
   Danach liegt unter **Releases** ein Entwurf mit allen Dateien. Prüfen und auf **Publish release** klicken.
