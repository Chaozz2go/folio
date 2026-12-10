---
pruefen_alle: 6 Monate
pruefen_bis: 2027-06-30
verantwortlich: Mia
---
# VPN einrichten

So verbindest du einen Laptop im Homeoffice mit dem Firmennetz. Die Anleitung ist bewusst als nummerierte Schritte geschrieben, damit man beim Telefonieren sagen kann: „Bei Schritt 3 hängt es.“ #vpn #netzwerk

> [!NOTE]
> Oben auf dieser Seite steht ein **Prüfdatum**: Mia soll die Anleitung alle 6 Monate durchsehen. Rechtsklick auf die Seite in der Kapitelleiste → **Prüfdatum festlegen…** zeigt die Einstellung. Ist das Datum erreicht, erscheint die Seite bei Mia unter **Meine Aufgaben → Seiten prüfen**.

## Schritte

1. VPN-Programm aus dem Softwarecenter installieren.
2. Profil importieren (liegt bei Mia, siehe [Ansprechpartner](../01%20Start/02%20Ansprechpartner.md)).
3. Mit dem Windows-Konto anmelden.
4. Prüfen, ob der Fileserver erreichbar ist:

```powershell
# Ist FS01 über das VPN erreichbar?
Test-NetConnection fs01.firma.local -Port 445

# Welche Adresse hat der Laptop im VPN?
Get-NetIPAddress -InterfaceAlias "VPN*" | Select-Object IPAddress
```

Die Adresse sollte im Bereich `10.0.99.x` liegen, siehe [Netzwerkplan](../02%20Netzwerk/01%20Netzwerkplan.md).

> [!WARNING]
> Keine Zugangsdaten in diese Seite schreiben. Passwörter gehören in den Passwort-Manager. Im Team-Bereich würde Folio dich sogar darauf hinweisen.

## Wenn es nicht klappt

| Meldung                       | Ursache                       | Lösung                                   |
| ----------------------------- | ----------------------------- | ---------------------------------------- |
| „Zeitüberschreitung“          | Kein Internet oder Hotel-WLAN | Mit dem Handy-Hotspot versuchen          |
| „Anmeldung fehlgeschlagen“    | Passwort abgelaufen           | Im Büro neues Passwort setzen            |
| Verbunden, aber kein Laufwerk | DNS greift nicht              | `ipconfig /flushdns`, dann neu verbinden |

Geht gar nichts mehr, ist es vielleicht eine Störung: Dann hilft das [Runbook VPN-Ausfall](../04%20Störungen/01%20Runbook%20VPN-Ausfall.md).

> [!TIP]
> Das Schlagwort `#vpn` oben im Text verbindet diese Seite mit allen anderen zum VPN, auch in anderen Büchern. Klick beim Lesen darauf.
