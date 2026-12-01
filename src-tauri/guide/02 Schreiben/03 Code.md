# Code

Codeblöcke zeigen Befehle und Skripte mit **farbiger Hervorhebung**, **Zeilennummern** und einem **Kopieren-Knopf** oben rechts.

## Sprache wählen

Beim Bearbeiten steht oben links im Codeblock die Sprache. Klicke darauf, um eine andere zu wählen: Bash, PowerShell, Python, SQL, JavaScript, YAML, JSON und viele mehr. Schneller geht es mit `/python`, `/sql` und so weiter.

## Beispiele

```powershell
# Neuen Benutzer im Active Directory anlegen
New-ADUser -Name "Max Mustermann" -SamAccountName "mmustermann" -Enabled $true
Get-ADUser -Filter * | Select-Object Name, Enabled
```

```bash
# Speicherplatz prüfen und große Ordner finden
df -h
du -sh /var/* | sort -h | tail -5
```

```python
def gruss(name: str) -> str:
    """Begrüßt jemanden freundlich."""
    return f"Hallo {name}!"

print(gruss("Welt"))
```

```sql
SELECT name, abteilung, COUNT(*) AS anzahl
FROM mitarbeiter
WHERE aktiv = 1
GROUP BY name, abteilung
ORDER BY anzahl DESC;
```

```yaml
server:
  name: web01
  ports: [80, 443]
  backup: true
```

> [!TIP]
> Ohne gewählte Sprache bleibt ein Codeblock schlichter Text. Das ist praktisch für Ausgaben oder Logdateien.
