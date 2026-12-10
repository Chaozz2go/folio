# Netzwerkplan

So ist das Netz der Beispielfirma aufgebaut. Das Diagramm ist kein Bild, sondern ein paar Zeilen Text: Beim Bearbeiten siehst du den Text und darunter die Vorschau. Ändere zum Beispiel `Drucker` in `Drucker Büro`, und das Bild passt sich an. #netzwerk

```mermaid
flowchart TB
  Internet((Internet)) --- FW[Firewall]
  FW --- VPN[VPN-Gateway]
  FW --- SW[Core-Switch]
  SW --- FS01[Fileserver FS01]
  SW --- DC01[DC01 Anmeldung]
  SW --- WLAN[WLAN]
  SW --- DR[Drucker]
  VPN -.-> Home[Homeoffice]
```

## Der Serverraum

![Serverraum mit Rack, Switch und Servern](../bilder/serverraum.png)

Bilder fügst du beim Bearbeiten mit **Bild einfügen**, `/bild` oder einfach mit `Strg + V` ein, zum Beispiel einen Screenshot. Klick beim Bearbeiten auf das Bild und zieh am Griff unten rechts, um es kleiner zu machen.

## Adressen

| Netz          | Bereich           | Zweck                 |
| ------------- | ----------------- | --------------------- |
| Büro          | `10.0.10.0/24`    | Arbeitsplätze, Drucker |
| Server        | `10.0.20.0/24`    | FS01, DC01            |
| VPN           | `10.0.99.0/24`    | Homeoffice            |
| Gäste-WLAN    | `192.168.50.0/24` | nur Internet          |

## Weiter

- Wie man von zu Hause ins Netz kommt: [VPN einrichten](../02%20Netzwerk/02%20VPN%20einrichten.md)
- Der wichtigste Server: [Fileserver FS01](../03%20Server/01%20Fileserver%20FS01.md)
- Die Einstellungen des Routers liegen als Datei im Kapitel: **Router-Konfiguration.txt** in der Kapitelleiste links.
