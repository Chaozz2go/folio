# Fileserver FS01

Ein **Steckbrief** pro Server: Was ist das für ein Gerät, wo steht es, wer kümmert sich? Steht das als Tabelle oben auf der Seite, findet man es auch nachts um drei schnell. #fs01 #server

| Eigenschaft     | Wert                                                   |
| --------------- | ------------------------------------------------------ |
| Rolle           | Dateiablage für alle Abteilungen                       |
| Standort        | Serverraum, Rack 1, Höheneinheit 12                    |
| Betriebssystem  | Windows Server 2022                                    |
| Adresse         | `10.0.20.10`, siehe [Netzwerkplan](../02%20Netzwerk/01%20Netzwerkplan.md) |
| Verantwortlich  | Jonas, siehe [Ansprechpartner](../01%20Start/02%20Ansprechpartner.md) |
| Sicherung       | täglich 22 Uhr, siehe [Datensicherung](../03%20Server/02%20Datensicherung.md) |

## Freigaben

| Freigabe        | Pfad                 | Wer darf                 |
| --------------- | -------------------- | ------------------------ |
| `\\fs01\daten`  | `D:\Daten`           | alle                     |
| `\\fs01\it`     | `D:\IT`              | nur IT                   |
| `\\fs01\scans`  | `D:\Scans`           | alle, nur lesen          |

## Speicherplatz prüfen

```powershell
Get-PSDrive -PSProvider FileSystem |
  Select-Object Name, @{n="Frei (GB)"; e={[math]::Round($_.Free / 1GB, 1)}}
```

Auf einem Linux-Server ginge dasselbe so:

```bash
df -h
du -sh /srv/* | sort -h | tail -5
```

## Anhang

Ein Auszug aus der Ereignisanzeige hängt als Datei an dieser Seite. Ein Klick öffnet die **Vorschau** mit Zeilennummern; die Suche darin zeigt nur die passenden Zeilen. Probier es mit `Warnung`:

[📎 fs01-ereignisse.log](../dateien/fs01-ereignisse.log)

> [!TIP]
> Dateien hängst du beim Bearbeiten über **…** → **Musik, Video oder andere Datei einfügen** an, oder du ziehst sie einfach in die Seite. Sie liegen dann im Ordner `dateien` des Buchs.
