# Diagramme

Folio zeichnet Diagramme aus einfachem Text. Dafür stellst du einen Codeblock auf die Sprache **Mermaid (Diagramm)**, oder tippst beim Bearbeiten `/diagramm`. Beim Lesen siehst du nur das Bild, beim Bearbeiten den Text und darunter die Vorschau.

## Ablauf

```mermaid
flowchart LR
  A[Störung gemeldet] --> B{Neustart hilft?}
  B -->|ja| C[Ticket schließen]
  B -->|nein| D[Logs prüfen]
  D --> E[Fehler beheben]
  E --> C
```

## Netzwerkplan

```mermaid
flowchart TB
  Internet((Internet)) --- FW[Firewall]
  FW --- SW[Switch]
  SW --- SRV[Server]
  SW --- PC1[Arbeitsplatz 1]
  SW --- PC2[Arbeitsplatz 2]
  SW --- DR[Drucker]
```

## Ablauf zwischen Beteiligten

```mermaid
sequenceDiagram
  Nutzer->>Helpdesk: Passwort vergessen
  Helpdesk->>AD: Passwort zurücksetzen
  AD-->>Helpdesk: erledigt
  Helpdesk-->>Nutzer: Neues Passwort per Telefon
```

## Anteile

```mermaid
pie title Tickets nach Kategorie
  "Hardware" : 35
  "Software" : 45
  "Netzwerk" : 20
```

> [!TIP]
> Weitere Diagrammarten und die genaue Schreibweise findest du in der Mermaid-Dokumentation im Internet unter mermaid.js.org. Ein Tippfehler wird direkt unter dem Code angezeigt.
