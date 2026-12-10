# Wartung {{Server}}

**Datum:** {{Datum}}
**Durchgeführt von:** {{Ich}}
**Ticket:** {{Ticket}}

> [!NOTE]
> Diese Seite ist als **Vorlage** gedacht. Speichere sie mit Rechtsklick in der Kapitelleiste → **Als Vorlage speichern…**. Legst du danach eine Seite aus ihr an, fragt Folio nach `{{Server}}` und `{{Ticket}}`. `{{Datum}}` und `{{Ich}}` füllt es selbst mit dem heutigen Datum und deinem Namen. Diesen Hinweis löschst du in der Vorlage am besten.

## Vorher

- [ ] Wartung angekündigt
- [ ] Sicherung von {{Server}} geprüft, siehe [Datensicherung](../03%20Server/02%20Datensicherung.md)

## Durchführung

```powershell
# Zuletzt installierte Updates auf {{Server}}
Get-HotFix -ComputerName {{Server}} | Sort-Object InstalledOn -Descending | Select-Object -First 5
```

- [ ] Updates eingespielt
- [ ] Neu gestartet

## Nachher

- [ ] Dienste laufen
- [ ] Im Logbuch von {{Server}} vermerkt
