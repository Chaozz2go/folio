---
art: runbook
systeme: VPN
verantwortlich: Mia
---
# Runbook VPN-Ausfall

Ein **Runbook** ist eine Anleitung für den Störungsfall. Diese Seite ist als Runbook für das System **VPN** markiert: Oben steht die Leiste mit System und Verantwortlicher. Legt jemand in einem Incident-Buch einen Incident mit dem System „VPN“ an, zeigt Folio dort den Knopf **Runbook VPN**, und **Checkliste übernehmen** trägt die Punkte unten in den Incident ein. #vpn #störung

## Prüfen

- [ ] Betrifft es alle oder nur einzelne? Kurz im Team-Chat fragen.
- [ ] Ist das Internet im Büro da? Webseite aufrufen.
- [ ] Läuft das VPN-Gateway? Siehe [Netzwerkplan](../02%20Netzwerk/01%20Netzwerkplan.md).
- [ ] Zertifikat abgelaufen? Datum im Gateway prüfen.

## Wiederherstellen

- [ ] Dienst auf dem Gateway neu starten
- [ ] Mit einem Test-Laptop verbinden, wie in [VPN einrichten](../02%20Netzwerk/02%20VPN%20einrichten.md) Schritt 4
- [ ] Betroffene informieren: „{{System}}-Störung {{Incident}} behoben um {{Uhrzeit}}“

> [!TIP]
> `{{System}}`, `{{Incident}}` und `{{Uhrzeit}}` sind **Platzhalter**. Übernimmt ein Incident diese Checkliste, setzt Folio dort die Systeme, die Incident-Nummer und die Uhrzeit ein. Hier im Runbook bleiben sie stehen.

## Wer hilft

- Netzwerk: @Mia
- Vertretung: @Jonas

Mehr unter [Ansprechpartner](../01%20Start/02%20Ansprechpartner.md). Was nach der letzten Störung noch offen ist, steht unter [Offene Punkte](../04%20Störungen/02%20Offene%20Punkte.md).
