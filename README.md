# Folio

**Folio ist ein digitales Bücherregal für deine eigenen Texte, Bilder, PDFs und Medien.**
Du legst Bücher an, teilst sie in Kapitel und Seiten und schreibst darin wie auf Papier.
Alles bleibt als ganz normale Dateien auf deinem Rechner. Es gibt keine Cloud, kein Konto und keine Datenbank.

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

<sub>Die Bilder zeigen Beispielbücher.</sub>

---

## Was Folio kann

> Beim ersten Start liegt das Buch **„Willkommen bei Folio“** im Regal: eine Startseite mit allen Funktionen und je einer Seite zum Ausprobieren. Unter **Einstellungen → Einführungsbuch anlegen** holst du es jederzeit neu.

- **Bücherregal:** Bücher stehen als Einbände auf einem Regalbrett, mit Symbol, Untertitel und einem Motiv passend zur Farbe („Einband gestalten…“) oder eigenem Titelbild. Gruppiert in mehrere Regale, dazu „Zuletzt bearbeitet“ und „Favoriten“.
- **Kapitel und Seiten:** Anlegen, umbenennen und per Drag & Drop umsortieren. Seiten lassen sich samt Bildern in ein anderes Buch verschieben. Gelöschtes holt „Rückgängig“ ein paar Sekunden lang zurück.
- **Weiterlesen:** Das Bücherregal zeigt die zuletzt geöffneten Seiten.
- **Schnellnotiz:** Knopf „Notiz“ oder `Strg + Alt + N` legt eine Seite im Buch „Eingang“ an, zum späteren Einsortieren.
- **Lesemodus:** Bücher öffnen sich zum Lesen. Erst „✏️ Bearbeiten“ (oder `Strg + E`) erlaubt Änderungen, „✓ Fertig“ beendet sie.
- **Schriftgröße nach Wunsch:** mit `Strg + Mausrad` oder `Strg + +/−`.
- **Seitenleiste:** Gliederung mit Wortzahl und Lesezeit, Backlinks und frühere Versionen der Seite auf einen Blick.
- **Suchen und Ersetzen** in der offenen Seite mit `Strg + F` / `Strg + H`; Rechtschreibprüfung (abschaltbar).
- **Tabellen bearbeiten:** Zeilen, Spalten und Kopfzeile direkt über die Werkzeugleiste. Bilder lassen sich mit der Maus verkleinern.
- **Schreiben wie auf Papier:**
  - Überschriften, Listen, Checklisten, Tabellen, Zitate und Code.
  - Codeblöcke mit Sprachauswahl, farbiger Hervorhebung (Python, JavaScript, SQL, Bash und viele mehr), Zeilennummern und Kopieren-Knopf.
  - `/` tippen öffnet ein Menü für Überschriften, Listen, Code, Tabellen, Hinweisboxen und Diagramme.
  - Hinweisboxen (Hinweis, Tipp, Wichtig, Warnung, Achtung), gespeichert wie auf GitHub: `> [!WARNING]`.
  - Diagramme aus Text: einen Codeblock auf „Mermaid“ stellen, Folio zeichnet Abläufe, Netzwerkpläne oder Zeitleisten.
  - Bilder einfügen, Audio und Video abspielen, Dateien anhängen.
- **Verweise zwischen Seiten:** Mit `[[` auf eine andere Seite verlinken. Jede Seite zeigt, wo sie erwähnt wird.
- **Gliederung:** Eine Leiste mit den Überschriften der Seite zum schnellen Springen.
- **PDFs:**
  - Direkt im Buch lesen, Text markieren und kopieren.
  - Auf Wunsch als bearbeitbare Textseite übernehmen.
- **Volltextsuche über alle Bücher:**
  - Findet auch ganze Sätze.
  - Toleriert Tippfehler und andere Wortformen.
  - Ein Klick springt genau zur Fundstelle, auch in PDFs.
- **Export:** Ein Buch, Kapitel oder eine Seite als **PDF** oder **Word (.docx)**.
- **Sicherheit:**
  - Tägliche automatische Sicherung als ZIP, die letzten 14 bleiben.
  - „Verlauf“ pro Seite: frühere Fassungen ansehen und wiederherstellen.
- **Seitenvorlagen:** Eine Seite als Vorlage speichern und neue Seiten daraus anlegen.
- **Meine Aufgaben:** Alle offenen Checkboxen, die dich nennen (`@Name` oder `— Name bis 15.12.2026`), aus allen Büchern, nach Fälligkeit sortiert und direkt abhakbar.
- **Word-Import:** .docx-Dateien mit Überschriften, Listen, Tabellen und Bildern als Seite übernehmen, auf Wunsch eine Seite pro Überschrift 1.
- **Heller und dunkler Modus:** Wahlweise automatisch wie das Betriebssystem.
- **Portabel:** Folio läuft auf Wunsch komplett aus einem Ordner, z. B. von einem USB-Stick.
- **Im Team arbeiten:**
  - Jeder hat Folio auf seinem Rechner; dazu kommt ein gemeinsamer **Team-Ordner** (z. B. auf einem Netzlaufwerk).
  - Oben links zwischen **Privat** und **Team** wechseln; Bücher und Seiten lassen sich zwischen beiden verschieben.
  - Wer eine Team-Seite bearbeitet, sperrt sie für die anderen („Anna bearbeitet diese Seite seit 14:02 Uhr“). Nach 15 Minuten ohne Eingabe endet das Bearbeiten von selbst, abgestürzte Rechner geben ihre Sperren nach zwei Minuten frei, und im Notfall lässt sich eine Sperre aufheben.
  - Nur-Lese-Freigaben werden erkannt; eine Warnung erscheint, wenn im Team-Ordner schon eine neuere Folio-Version benutzt wurde.
  - Schnellnotizen landen immer in den privaten Büchern.
  - **Neu im Team:** was die anderen zuletzt angelegt, geändert oder kommentiert haben; ein Punkt am Buch zeigt Neues seit dem letzten Besuch.
  - **Kommentare am Rand:** Textstelle markieren, kommentieren, antworten, erledigen – ohne die Seite zu sperren.
  - **Warnung bei Passwörtern:** Sieht etwas im Team-Bereich nach einem Passwort oder Schlüssel aus, weist Folio darauf hin.
  - Dein Name und der Team-Ordner stehen unter **Einstellungen**.
- **Incident-Buch:**
  - Störungen mit fortlaufender Nummer, Priorität (P1–P4) und Phasen: Untersuchen → Behoben → Beobachten → Nachbereitung → Abgeschlossen.
  - Rollen Leitung, Technik und Kommunikation („Ich übernehme“).
  - Checklisten je Priorität und eine Systemliste mit Runbook-Verweisen ins Handbuch, gepflegt als normale Seiten im Kapitel „Vorgaben“.
  - Zeitlinie mit farbigen Arten (Beobachtung, Maßnahme, Entscheidung, Kommunikation), wichtigen und ausgeblendeten Einträgen; Einträge gehen auch, während jemand anderes den Incident bearbeitet.
  - Statusmeldung zum Kopieren, Folgeaufgaben mit Person und Datum.
  - Übersicht als Tafel oder Liste, mit Monatszahlen und allen offenen Folgeaufgaben.
  - Bericht als PDF oder Word mit Dauer und Rollen.

### Deine Daten gehören dir

Ein Buch ist ein Ordner, ein Kapitel ein Unterordner und eine Seite eine Markdown-Datei (`.md`).
Bilder, PDFs und Anhänge liegen daneben. Auch Favoriten, Lesezeichen und die Gestaltung des Einbands
stehen in der `buch.json` des Buchs, wandern also mit in Sicherungen und auf andere Rechner. Du kannst alles jederzeit mit dem Explorer,
einem Texteditor oder einem anderen Programm öffnen. Folio sperrt nichts ein.

```
Bücherregal/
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
- **Sicherungen** liegen im Ordner `<Regalname> Sicherungen` neben deinem Bücherregal.
  Im Regal holst du sie über „Jetzt sichern“ und „Sicherungen öffnen“.
- **Frühere Fassungen** einer Seite: Knopf „🕘 Verlauf“ in der Werkzeugleiste.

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
