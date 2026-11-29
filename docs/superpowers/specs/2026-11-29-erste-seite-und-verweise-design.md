# Erste Seite und Verweise – Design

Ergänzung zu `2026-11-29-buch-app-design.md`. Vom Nutzer am 2026-11-29 freigegeben.

## Warum
- Ein neues Buch soll sofort beschreibbar sein (wie bei BookStack), ohne erst Kapitel und Seite anlegen zu müssen.
- Gesammeltes Wissen hängt zusammen: Seiten sollen auf andere Bücher, Kapitel und Seiten verweisen können, und man soll rückwärts sehen, wer auf eine Seite verweist.

## Ziele
1. **Erste Seite:** `create_book` legt „Kapitel 1“ mit einer leeren „Seite 1“ an. Nach dem Anlegen öffnet die App das Buch direkt auf dieser Seite, der Cursor steht im Editor.
2. **Verweis einfügen:** `[[` im Editor oder der Knopf „Verweis“ in der Werkzeugleiste öffnet eine Auswahl über alle Bücher, Kapitel und Seiten des Regals mit Filterfeld. Die Auswahl fügt einen Link ein. Ist Text markiert, wird dieser Text zum Link; sonst wird der Zieltitel eingefügt.
3. **Verweis öffnen:** Strg+Klick auf einen Link öffnet ihn (wie in Word). Interne Verweise öffnen das Ziel: Buch → erste Seite, Kapitel → erste Seite des Kapitels, Seite → die Seite. Externe Links (http/https/mailto) öffnen im Browser. Gibt es das Ziel nicht mehr, erscheint eine Meldung.
4. **Plain bleibt plain:** Gespeichert wird ein normaler Markdown-Link, relativ von der Seite aus: `[Titel](../../Buch/01 Kapitel/02 Seite.md)`. Bücher und Kapitel sind Ordner-Links mit `/` am Ende. Da alle Seiten gleich tief liegen, beginnt jeder Verweis mit `../../`. Er bleibt deshalb gültig, wenn die verweisende Seite innerhalb ihres Buches verschoben wird. Leerzeichen und Sonderzeichen `%()<>[]#?\` werden prozentkodiert, Umlaute bleiben lesbar.
5. **Verweise bleiben heil:** Benennt die App ein Buch, Kapitel oder eine Seite um oder nummeriert sie neu (Umbenennen, Sortieren, Verschieben, Anlegen, Löschen), passt sie alle Verweise im ganzen Regal an, die auf ein betroffenes Ziel oder etwas darunter zeigen. Sonst ändert sich in den Dateien kein Byte. Verweise auf Gelöschtes bleiben stehen und gelten als „nicht gefunden“.
6. **Wird erwähnt in:** Unter jeder Markdown- und PDF-Seite steht eine Liste der Seiten, die auf diese Seite, ihr Kapitel oder ihr Buch verweisen, angezeigt als Buch › Kapitel › Seite. Ein Klick öffnet die Seite. Die Seite selbst wird nicht aufgeführt. Ohne Treffer wird nichts angezeigt.

## Nicht-Ziele
- Verweise auf Überschriften innerhalb einer Seite (`#anker`). Ein Anker bleibt beim Umschreiben erhalten, wird aber nicht angesprungen.
- Änderungen außerhalb der App (zum Beispiel Umbenennen im Explorer) werden nicht nachgeführt.
- Wiki-Syntax `[[...]]` in den Dateien. In den Dateien stehen nur normale Markdown-Links.

## Ansätze
- **A – normale relative Markdown-Links, die die App beim Umbenennen nachführt (gewählt).** Die Links funktionieren auch in anderen Programmen. Nachteil: Die App muss bei jeder Umbenennung die Links im Regal umschreiben.
- B – Wiki-Links `[[Buch/Seite]]` nach Titel. Robust beim Umnummerieren, aber in anderen Programmen kein klickbarer Link. Das widerspricht „plain verfügbar“.
- C – feste IDs in einer Front Matter jeder Seite. Unsichtbar robust, verändert aber jede Datei und macht die Dateien unleserlicher.

## Technik (meine Wahl)
- **Rust-Modul `shelf/links.rs`:**
  - Links finden und auflösen (nur Inline-Links `[..](..)`, nicht in Code-Blöcken oder Inline-Code);
  - `href` für eine ID erzeugen;
  - umschreiben anhand einer Umbenennungsliste;
  - Rückverweise.
- **Umbenennungen erfassen:** Alle Umbenennungen in `ops`/`fsutil` laufen über eine Hilfsfunktion, die sie threadlokal protokolliert. Die Befehle verketten das Protokoll zu „alte ID → neue ID“, Zwischen- und Platzhalternamen fallen dabei heraus. Danach schreiben sie die Verweise atomar um, aktualisieren den Suchindex und senden `shelf-changed` für die umgeschriebenen Seiten selbst. Der Watcher würde diese Änderungen sonst als eigene unterdrücken, und eine offene Seite würde den alten Link zurückspeichern.
- **Neue Befehle:**
  - `link_targets()`: alle Ziele mit Art, ID, Pfadanzeige und fertigem `href`;
  - `resolve_link(page_id, href)`: Art, Buch und zu öffnende Seite, oder nichts;
  - `backlinks(page_id)`.
- **Frontend:**
  - Link-Picker als Dialog;
  - `[[` per `handleTextInput`;
  - Strg+Klick per `handleClick`;
  - Rückverweisliste unter der Seite, neu geladen beim Öffnen und bei `shelf-changed`.
