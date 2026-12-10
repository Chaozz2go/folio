# Folio

**Folio ist ein digitales Bücherregal für Anleitungen, Notizen, Störungen und Akten – für dich allein oder gemeinsam im Team.**
Du legst Bücher an, teilst sie in Kapitel und Seiten und schreibst darin wie auf Papier.
Alles bleibt als ganz normale Dateien auf deinem Rechner oder im Team-Ordner: keine Cloud, kein Konto, keine Datenbank.

Folio läuft unter **Windows** und **Linux**.

➡️ **[Zum Download (neueste Version)](../../releases/latest)**

![Die Startseite von Folio: Aufgaben, zuletzt bearbeitete Seiten und die eigenen Bücher](docs/screenshots/startseite.png)

## Auf einen Blick

- 📚 **Bücher statt Dateichaos:** Regale, Bücher, Kapitel und Seiten. Im Explorer sieht alles genauso aus.
- ✍️ **Schreiben wie auf Papier:** Checklisten, Tabellen, Codeblöcke, Hinweisboxen, Diagramme, Bilder und PDFs.
- 🔎 **Alles wiederfinden:** Volltextsuche über alle Bücher, auch in PDFs, mit Tippfehler-Toleranz.
- ✅ **Meine Aufgaben:** Was dich nennt (`@Chris`, `— Chris bis 15.12.`), aus allen Büchern, nach Fälligkeit sortiert. Auch wiederkehrend.
- 👥 **Im Team:** ein gemeinsamer Ordner auf dem Netzlaufwerk, Sperren beim Bearbeiten, Kommentare und eine Team-Übersicht.
- 🚨 **Incidents:** Störungen mit Phasen, Rollen, Zeitlinie, Runbooks und Bericht, dazu eine Übersicht über alle.
- 🖥️ **Server-Logbuch:** pro Server festhalten, was wann gemacht wurde, mit Screenshots und Dateien, dazu eine Übersicht über alle Server und wiederkehrende Wartung, die sich beim Abhaken selbst einträgt.
- 🗂️ **Akten:** Scans hineinziehen, zuordnen, automatisch benennen und als eine PDF drucken.
- 📰 **Hefte und E-Books:** Zeitschriften als PDF oder EPUB hineinziehen, nach Jahr mit Titelbildern, im Vollbild lesen.
- 🛟 **Sicher:** tägliche Sicherungen, Verlauf jeder Seite und ein Papierkorb, der Gelöschtes 30 Tage aufhebt.

---

## So sieht Folio aus

| | |
|---|---|
| ![Eine Seite im Lesemodus mit Checkliste, Codeblock, Gliederung und Backlinks](docs/screenshots/buch.png) | ![Bearbeiten mit Werkzeugleiste, Codeblock und Hinweisboxen](docs/screenshots/bearbeiten.png) |
| **Lesen:** Kapitel links, Gliederung und Backlinks rechts. Oben der Pfad bis zur Seite. | **Bearbeiten:** Werkzeugleiste, farbige Codeblöcke, Hinweisboxen und das `/`-Menü. |
| ![Das Bücherregal mit „Neu im Team“](docs/screenshots/regal.png) | ![Volltextsuche über alle Bücher](docs/screenshots/suche.png) |
| **Bücherregal:** Einbände mit Symbol und Motiv, Regale als Reiter, Suche und Sortierung. | **Suche:** `Strg + K` durchsucht alle Bücher auf einmal und springt zur Fundstelle. |
| ![Meine Aufgaben, nach Fälligkeit sortiert](docs/screenshots/aufgaben.png) | ![Die Team-Übersicht mit Mitgliedern, Aktivität und Aufgaben](docs/screenshots/team.png) |
| **Meine Aufgaben:** alles, was dich nennt, aus allen Büchern und beiden Bereichen. | **Team-Übersicht:** wer gerade was bearbeitet, was sich getan hat und was ansteht. |

### Incidents, Akten und mehr

| | |
|---|---|
| ![Die Incidents-Übersicht im dunklen Modus](docs/screenshots/dunkel.png) | ![Ein Incident mit Phase, Rollen, Runbooks und Zeitlinie](docs/screenshots/incident.png) |
| **Incidents-Übersicht** (hier im dunklen Modus): Kennzahlen, offene Störungen, Timeline und passende Runbooks. | **Ein Incident:** Phase, Priorität, Rollen, Runbooks und eine farbige Zeitlinie. |
| ![Eine Akte mit Dokumenten, die noch zugeordnet werden](docs/screenshots/akte.png) | ![Der Papierkorb mit gelöschten Büchern, Kapiteln und Seiten](docs/screenshots/papierkorb.png) |
| **Akten:** Dateien hineinziehen, zuordnen, nach Dokumentliste benennen und drucken. | **Papierkorb:** Gelöschtes bleibt 30 Tage und lässt sich an seinen Platz zurückholen. |
| ![Die Einstellungen mit Darstellung, Hintergrund und Einrichtung](docs/screenshots/einstellungen.png) | |
| **Einstellungen:** Darstellung, Folio im Hintergrund, Sicherungen, Protokoll und Tastenkürzel. | |

<sub>Die Bilder zeigen Beispielbücher.</sub>

---

## Was Folio kann

> Beim ersten Start legt Folio sein Bücherregal selbst an und stellt das Buch **„Willkommen bei Folio“** hinein: jede Funktion mit einer Seite zum Ausprobieren. Daneben steht das **„Beispiel-Handbuch“**, ein kleines IT-Handbuch, in dem Verweise, Aufgaben mit `@Name`, Tabellen, Code, Diagramme, Anhänge, Schlagwörter und ein Runbook schon zusammenspielen. Beide lassen sich unter **Einstellungen → Allgemein → Einführung** jederzeit neu anlegen. Der **Einrichtungsassistent** fragt nach Name, Speicherort, Backup-Ordner und Team-Ordner. Mit **Später** geht es sofort los.

### Lesen und Schreiben

- **Lesemodus und Bearbeiten:** Bücher öffnen sich zum Lesen, **Bearbeiten** (`Strg + E`) erlaubt Änderungen, **Fertig** beendet sie. Folio speichert automatisch.
- **Durchblättern wie ein Buch:** Am Ende einer Seite weiterscrollen öffnet die nächste – Text, PDF oder Datei, in Kapitelreihenfolge.
- **Schreiben:** Überschriften, Listen, Checklisten, Tabellen, Zitate und Code; das **`/`-Menü** fügt alles per Tastatur ein.
- **Codeblöcke** mit Sprachauswahl, Hervorhebung, Zeilennummern und Kopieren-Knopf.
- **Hinweisboxen** (Hinweis, Tipp, Wichtig, Warnung, Achtung), gespeichert wie auf GitHub: `> [!WARNING]`.
- **Diagramme aus Text** (Mermaid): Abläufe, Netzwerkpläne, Zeitleisten.
- **Bilder** einfügen (auch per `Strg + V`) und verkleinern, **Audio und Video** abspielen, **Dateien** anhängen.
- **Verweise** mit `[[` auf andere Seiten; jede Seite zeigt, wo sie erwähnt wird (Backlinks).
- **Tabs nur auf Wunsch** (Strg-Klick oder mittlere Maustaste), zwei Tabs auch nebeneinander: „Nebeneinander öffnen“ im Rechtsklickmenü von Büchern und Seiten oder das Spalten-Symbol auf einem Tab.
- **Suchen und Ersetzen** in der Seite, **Rechtschreibprüfung**, Schriftgröße mit `Strg + Mausrad`, Fokusmodus, Vollbild (`F11`), heller und dunkler Modus.

### Ordnen und Finden

- **Startseite:** Begrüßung, Weiterlesen, Meine Aufgaben, Zuletzt bearbeitet, aktive Incidents, Team-Aktivität und deine Bücher – nur aus echten Daten.
- **Bücherregal:** Einbände mit Symbol, Untertitel und Motiv oder eigenem Bild. **Regale** sind echte Ordner (z. B. eines pro Jahr) und erscheinen als Reiter; dazu Suche, Sortierung und **Favoriten** in der Seitenleiste.
- **Kapitel und Seiten** anlegen, umbenennen, per Drag & Drop sortieren und samt Bildern in ein anderes Buch verschieben.
- **Volltextsuche** (`Strg + K`) über alle Bücher, auch in PDFs: findet ganze Sätze, verzeiht Tippfehler und springt zur Fundstelle.
- **Schlagwörter:** `#vpn` oder `#drucker` irgendwo im Text verbindet Seiten über Bücher hinweg. Ein Klick auf das Schlagwort oder `#vpn` in der Suche zeigt alle Seiten damit.
- **Texterkennung für Scans:** Gescannte PDFs und Bilder (PNG, JPG) liest Folio im Hintergrund mit Tesseract, ganz ohne Internet. Danach findet die Suche auch „Bescheid vom 03.11.“ im Scan.
- **Meine Aufgaben:** alle offenen Checkboxen, die dich nennen (`@Name` oder `— Name bis 15.12.2026`), nach Fälligkeit sortiert und direkt abhakbar. Dazu **Erwähnungen** aus Text, Zeitlinien und Kommentaren.
- **Neue Aufgabe** per Formular (für wen, fällig am, Wiederholung), ohne ein Buch zu wählen; im Editor über `/` → „Aufgabe für jemanden …“. Aufgaben mit `@Name` verschwinden beim Abhaken aus dem Buch.
- **Wiederkehrende Aufgaben** (mit 🔁 gekennzeichnet): `- [ ] Backup-Band wechseln jeden Montag bis 07.12.2026` kommt nach dem Abhaken mit dem nächsten Termin wieder (`täglich`, `wöchentlich`, `monatlich`, `jährlich`, `jeden Montag`, `alle 3 Monate` …).
- **Prüfdatum für Seiten:** Rechtsklick → „Prüfdatum festlegen…“ (alle 3, 6, 12 oder 24 Monate, mit Verantwortlichem). Fällige Seiten stehen unter „Meine Aufgaben“ und in der Glocke; **Geprüft** schiebt das nächste Datum weiter. So veralten Anleitungen nicht unbemerkt.
- **Glocke:** Erwähnungen, fällige Aufgaben, zu prüfende Seiten und Hinweise zu den Sicherungen an einer Stelle.
- **Schnellnotiz:** `Strg + Alt + N` – auch aus anderen Programmen – öffnet die Notizseite des Tages im Buch „Eingang“.
- **Seitenvorlagen:** unter „Vorlagen“ anlegen oder eine Seite per Rechtsklick als Vorlage speichern. **Platzhalter** wie `{{Server}}` oder `{{Ticket}}` fragt Folio beim Anlegen ab und setzt sie überall ein; `{{Datum}}`, `{{Uhrzeit}}`, `{{Ich}}` und `{{Titel}}` füllen sich selbst.
- **Beliebige Dateien** (Excel, ZIP, Skripte …) auf ein Kapitel ziehen: Sie stehen in der Kapitelleiste wie Seiten, mit Vorschau.
- **Import** von PDFs (lesbar, durchsuchbar, auf Wunsch als Textseite) und **Word-Dateien** (.docx).
- **Notizen übernehmen** aus Obsidian, Joplin oder jedem Ordner mit Markdown-Dateien: ein neues Buch mit einem Kapitel je Ordner, Verweisen, Bildern, Anhängen und Schlagwörtern.

### Im Team

- Jeder hat Folio auf seinem Rechner; dazu kommt ein gemeinsamer **Team-Ordner**, z. B. auf einem Netzlaufwerk. Oben links wechselst du zwischen **Privat** und **Team**.
- **Team-Übersicht:** Mitglieder und wer gerade was bearbeitet, gemeinsame Bücher, Aktivität, deine Aufgaben und die letzten Kommentare.
- **Sperren:** Wer eine Seite bearbeitet, sperrt sie für die anderen („Anna bearbeitet diese Seite seit 14:02 Uhr“). Vergessene Sperren lösen sich nach 15 Minuten ohne Eingabe.
- **Neu im Team** im Regal und ein Punkt an Büchern mit Neuem; **Kommentare am Rand**, ohne die Seite zu sperren.
- **Netzlaufwerk weg?** Statt leerer Listen sagt Folio, dass der Team-Ordner nicht erreichbar ist, und öffnet die Team-Bücher von selbst wieder, sobald er da ist.
- **Fertig eingestellt weitergeben:** Eine Datei `team.txt` neben der `Folio.exe` mit dem Pfad des Team-Ordners – der Einrichtungsassistent trägt ihn beim ersten Start ein.
- Warnung bei Passwörtern im Team-Bereich, Nur-Lese-Freigaben werden erkannt, Hinweis bei neuerer Folio-Version im Team-Ordner.

### Incidents

- **Incidents-Übersicht** über alle Incident-Bücher: aktive, beobachtete und behobene Störungen, die längste laufende, offene Incidents mit Filtern, Timeline, Verteilung nach Status und Priorität, passende Runbooks.
- Störungen mit fortlaufender Nummer, Priorität (P1–P4) und Phasen: Untersuchen → Beobachten → Nachbereitung → Abgeschlossen. „Dienst wiederhergestellt“ merkt sich die Uhrzeit für die Ausfalldauer.
- Rollen **Leitung**, **Technik** und **Kommunikation**, **Checklisten je Priorität** und eine **Systemliste**.
- **Runbooks:** Jede Seite lässt sich als Runbook für bestimmte Systeme markieren und erscheint dann im passenden Incident; **Checkliste übernehmen** trägt die Prüfschritte ein. In der Nachbereitung fragt Folio, ob das Runbook funktioniert hat.
- **Zeitlinie** mit farbigen Arten (Beobachtung, Maßnahme, Entscheidung, Kommunikation) und Screenshots – auch während jemand anderes den Incident bearbeitet.
- **Statusmeldung** zum Kopieren, **Folgeaufgaben** mit Person und Datum, **Bericht** als PDF oder Word.

### Server-Logbuch

- Buchart **Server-Logbuch** mit eigenem Menüpunkt **Logbuch**: jeder Server hat eine Seite, der neueste Eintrag steht oben.
- Einträge mit Datum, Uhrzeit, Name und Art (**Wartung**, **Änderung**, **Störung**, **Notiz**), dazu Screenshots, Dateien und Aufzählungen wie bei Incidents.
- **Übersicht:** Server wählen und sofort eintragen, Karten mit dem letzten Eintrag je Server, die neuesten Einträge aller Server, filterbar nach Art.
- **Wiederkehrende Wartung:** „Wartung planen…“ legt Aufgaben wie „Windows-Updates einspielen, monatlich“ im Abschnitt **Wartung** des Servers an. Abgehakt kommt die Aufgabe mit dem nächsten Termin wieder, und das Logbuch bekommt automatisch einen Wartungs-Eintrag. Fällige und überfällige Wartung steht oben in der Übersicht.

### Hefte und E-Books

- Buchart **Hefte** für Zeitschriften: PDFs und EPUBs hineinziehen, Folio sortiert nach dem Jahr im Dateinamen (`ct.25.03.pdf` → 2025) und zeigt sie als Titelbilder.
- **E-Book-Leser** für EPUB in jedem Buch: Schriftgröße, Inhaltsverzeichnis, Fortschritt; Folio merkt sich, wo du aufgehört hast.
- **Vollbild** (`F11`) für jedes Buch: nur die Seite, Blättern mit den Pfeiltasten.
- Hefte-Bücher bleiben von Haus aus aus den Sicherungen; jedes Buch lässt sich herausnehmen.

### Akten

- Buchart **Akte**, z. B. für BAföG-Akten: Dateien aus Scanner oder Mail hineinziehen oder in den Akten-Ordner kopieren.
- **Zuordnen** mit Vorschau; Folio benennt die Datei nach der **Dokumentliste** (eine Tabelle auf einer Folio-Seite) und sortiert sie an ihren Platz.
- **Akte drucken:** die gewählten Dokumente als eine PDF in fester Reihenfolge.
- Die Dokumentlisten stehen im Buch **Akten-Vorgaben** (in älteren Versionen „Vorgaben“; Folio benennt es einmal um, Ordner und Akten bleiben unverändert).

### Sicherheit und Daten

- **Sicherungen** als ZIP in einen Ordner deiner Wahl (USB-Stick, OneDrive …): stündlich bis wöchentlich, 7 bis 60 bleiben. **Sicherung einspielen** holt das ganze Regal zurück; der Stand davor wird vorher selbst gesichert.
- **Papierkorb:** Gelöschte Bücher, Kapitel und Seiten bleiben 30 Tage und lassen sich an ihren Platz zurückholen. Im Team sieht man, wer was gelöscht hat.
- **Verlauf** jeder Seite: frühere Fassungen mit Autor ansehen, vergleichen und wiederherstellen.
- **Protokoll:** wer wann was gemacht hat (bis 7 Tage zurück), filterbar nach Person, Zeitraum und Stichwort.
- **Export** eines Buchs, Kapitels oder einer Seite als **PDF** oder **Word**.
- **Lesekopie für den Notfall:** Bei jeder Sicherung legt Folio alle Bücher zusätzlich als einfache Webseiten neben die Backups (Ordner `Lesekopie`, Start mit `index.html`): lesbar in jedem Browser, ohne Folio und ohne Netzwerk, mit Suche, Bildern und Anhängen. Unter **Einstellungen → Sicherungen** öffnen oder auf einen USB-Stick speichern.
- **Portabel:** Folio läuft auf Wunsch komplett aus einem Ordner, z. B. von einem USB-Stick, und hinterlässt nichts auf dem Rechner.

### Im Hintergrund (Windows)

- **Im Infobereich weiterlaufen** (von Haus aus an): Beim Schließen bleibt Folio unten rechts neben der Uhr, mit Menü für Öffnen, Schnellnotiz und Beenden.
- **Mit Windows starten**, dann unauffällig ohne Fenster.
- **Windows-Benachrichtigungen** für fällige Aufgaben und neue Erwähnungen.
- **Update-Hinweis** in der Glocke, wenn auf GitHub eine neuere Version liegt (abschaltbar, von Haus aus aus).

Alles einzeln unter **Einstellungen → Allgemein**.

### Deine Daten gehören dir

Ein Buch ist ein Ordner, ein Kapitel ein Unterordner und eine Seite eine Markdown-Datei (`.md`).
Bilder, PDFs und Anhänge liegen daneben, Favoriten, Lesezeichen und der Einband stehen in der `buch.json` des Buchs.
Du kannst alles jederzeit mit dem Explorer, einem Texteditor oder einem anderen Programm öffnen – Folio sperrt nichts ein.
Was nicht in die Seiten gehört (Verlauf, Vorlagen, Kommentare, Papierkorb, im Team-Ordner Sperren und Änderungen), liegt als Textdateien im versteckten Ordner `.buchapp`.

```
Bücherregal/
├── 2025/                 ← ein Regal (Ordner mit Büchern)
│   └── Mustermann, Max/
└── Allgemein/            ← das Standard-Regal
    └── IT-Handbuch/
        ├── buch.json
        ├── 01 Infrastruktur/
        │   ├── 01 Netzwerk.md
        │   └── 02 Netzplan.pdf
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

**Ist der Download echt?** Neben den Dateien liegt `SHA256SUMS.txt` mit der Prüfsumme jeder Datei. In PowerShell zeigt `Get-FileHash .\Folio_x.y.z_x64-setup.exe` die Prüfsumme deiner Datei. Sie muss mit der Zeile in `SHA256SUMS.txt` übereinstimmen.

---

## Installation

### Windows: Installer (empfohlen)

1. `Folio_x.y.z_x64-setup.exe` herunterladen und doppelklicken.
2. Den Schritten folgen. Danach steht Folio im Startmenü.
3. Beim ersten Start legt Folio sein Bücherregal unter `Dokumente\Folio\Bücherregal` an. Der Einrichtungsassistent fragt, ob du einen anderen Ort möchtest.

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

- **Suche:** `Strg + K` durchsucht alle Bücher, `Strg + F` nur die offene Seite.
- **Verweis einfügen:** In einer Seite `[[` tippen. Beim Lesen öffnet ein Klick den Verweis, beim Bearbeiten `Strg + Klick`.
- **Aufgaben verteilen:** `- [ ] Router tauschen — Anna bis 15.12.2026` erscheint bei Anna unter „Meine Aufgaben“.
- **Gelöscht?** Unter **Papierkorb** in der Seitenleiste 30 Tage lang zurückholen.
- **Frühere Fassungen** einer Seite: das Uhr-Symbol oben rechts.
- **Team einrichten:** Alle tragen unter **Einstellungen** denselben Team-Ordner ein (z. B. `\\server\freigabe\Folio`), oder ihr legt eine `team.txt` neben die `Folio.exe`. Teilt nicht euren eigenen Regal-Ordner, sonst fehlen die Sperren.
- **Hilfe:** das Fragezeichen oben rechts öffnet das Einführungsbuch.

---

## Selbst bauen (für Entwickler)

Folio ist mit [Tauri 2](https://tauri.app) (Rust) und React + TypeScript gebaut.

Voraussetzungen: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) und die
[Tauri-Voraussetzungen](https://tauri.app/start/prerequisites/) für dein System.

```bash
npm ci
npm run tauri dev      # Entwicklungsmodus
npm test               # Tests der Oberfläche
npm run lint           # ESLint (Fehler brechen CI ab, Hook-Hinweise sind Warnungen)
npm run format         # Prettier: formatiert src/ (CI prüft mit npm run format:check)
cd src-tauri && cargo test --lib   # Tests des Rust-Teils
cd src-tauri && cargo clippy --lib --all-targets -- -D warnings   # Lint des Rust-Teils
npx tauri build        # Installer und Programm bauen
```

Die Linux-Pakete lassen sich unter Windows über WSL (Ubuntu) bauen: `wsl -e bash scripts/build-linux.sh`.
Welche Pakete dafür nötig sind, steht oben im Skript.

### Neue Version veröffentlichen

GitHub baut alle Varianten (Windows-Installer, MSI, portable ZIP, AppImage, .deb) automatisch:

1. Versionsnummer setzen: `npm run set-version 1.2.0`. Die Version steht an einer Stelle, in `package.json`;
   `tauri.conf.json` und die App lesen sie von dort, das Skript trägt sie in die Lock-Dateien und `Cargo.toml` nach.
   Unter **Einstellungen → Allgemein → Neue Versionen** zeigt Folio, welche Version installiert ist.
2. Committen und pushen, dann unter **Actions → Release → Run workflow** das Tag eintragen (z. B. `v0.21.0`),
   oder ein passendes Tag pushen: `git tag v0.21.0 && git push origin v0.21.0`.
3. Der Workflow testet und baut alles (ca. 15–20 Minuten). Danach liegt unter **Releases** ein Entwurf mit allen Dateien.
   Als Beschreibung den Text aus `docs/release-notes/vX.Y.Z.md` einfügen, prüfen und auf **Publish release** klicken.
