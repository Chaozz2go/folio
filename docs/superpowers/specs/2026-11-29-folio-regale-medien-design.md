# Folio: Name, Regale und Medien – Design

Ergänzung zu den bisherigen Specs. Die Antworten des Nutzers vom 2026-11-29:
- Name **Folio**;
- jedes Buch steht in **genau einem Regal**;
- die Regale stehen auf dem Startbildschirm **untereinander**.

Alles, was nicht als „Nutzer“ markiert ist, ist meine Wahl.

## 1. Name „Folio“
- Folio heißt es überall, wo man den Namen sieht: Fenstertitel, Installer, Startmenü, Willkommensseite. Die Exe heißt `Folio.exe`, das portable Zip `Folio_<version>_portable.zip`.
- Die interne Kennung `de.buchapp.app` bleibt gleich. Sonst würde eine installierte App ihre Einstellungen (den gewählten Regal-Ordner) verlieren.
- Der Standardordner der portablen Version bleibt `Bücherregal`. Er heißt jetzt „Bibliothek“ im Sinne von „alle Regale“.

## 2. Regale (Kategorien)
- **Nutzer:** Jedes Buch steht in genau einem Regal, oder in keinem. Bücher ohne Regal stehen unter „Unsortiert“.
- **Speicherort:** Das Regal steht in `buch.json` als `"regal": "Programmieren"`. Die Ordner bleiben, wo sie sind, flach im Bibliotheksordner. So bleiben Pfade, Bilder und Verweise stabil, und man sieht das Regal auch ohne App.
- **Ansicht (Nutzer):**
  - Die Regale stehen untereinander, jedes mit Überschrift, Anzahl der Bücher und einer Kachel „+“ für ein neues Buch direkt in diesem Regal.
  - Mit einem Klick auf die Überschrift klappt man ein Regal ein oder aus. Der Zustand bleibt nur bis zum Schließen der App.
  - Die Regale sind alphabetisch sortiert, „Unsortiert“ kommt zuletzt.
- **Bedienung:**
  - Im Buch-Menü gibt es „In Regal stellen…“. Ein Dialog listet die vorhandenen Regale, bietet „Neues Regal…“ (Name eingeben) und „Kein Regal“.
  - Über das Menü an der Regal-Überschrift kann man ein Regal umbenennen. Das ändert alle Bücher dieses Regals.
  - Ein Regal ohne Bücher verschwindet von selbst. Es gibt kein separates „Regal löschen“.
- **Nicht dabei:** Bücher per Drag & Drop zwischen Regalen verschieben. Das wäre später denkbar.

## 3. Medien (Musik, Videos, andere Dateien)
- **Speicherort:** Jedes Buch hat neben `bilder/` einen Ordner `dateien/`. Dort landen alle Dateien, die keine Bilder sind. Bilder bleiben wie bisher in `bilder/`. Der Ordner wird nicht als Kapitel angezeigt.
- **Einfügen:**
  - Der Knopf „📎 Datei“ in der Werkzeugleiste öffnet einen Dialog für beliebige Dateien. Die Datei wird ins Buch kopiert.
  - Einfügen per Drag & Drop oder aus der Zwischenablage funktioniert für alle Dateitypen, nicht mehr nur für Bilder.
- **Darstellung in der Datei (plain bleibt plain):**
  - Musik (`mp3 wav ogg oga m4a aac flac opus`) und Video (`mp4 webm ogv mov m4v`) werden eingebettet wie Bilder: `![Titel](../dateien/lied.mp3)`. So betten es auch Obsidian und andere Programme ein. In Programmen ohne diese Funktion erscheint der Pfad.
  - Alle anderen Dateien werden ein normaler Link: `[📎 handbuch.zip](../dateien/handbuch.zip)`.
- **Darstellung in der App:**
  - Musik erscheint als Audio-Player, Video als Video-Player mit Steuerleiste, beides direkt im Text.
  - Andere Dateien sind Links mit 📎. Strg+Klick öffnet sie mit dem Standardprogramm von Windows. Das gilt auch für PDFs und Bilder aus `bilder/`/`dateien/`.
- **Sicherheit:**
  - Das Öffnen mit dem Standardprogramm erlaubt nur Dateien in `bilder/` oder `dateien/` des eigenen Buches. Die Prüfung macht das Rust-Backend.
  - Die CSP bekommt `media-src` für das Asset-Protokoll.
- **Nicht dabei:** Wiedergabelisten und eine Vorschau für Office-Dateien.
