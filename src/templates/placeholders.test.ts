// @vitest-environment node
import { describe, expect, it } from "vitest";
import { automaticValues, fill, placeholders } from "./placeholders";

const TEMPLATE = `# {{Titel}}

Server: {{Server}}, Ticket {{ Ticket }}, angelegt am {{Datum}} von {{Ich}}

\`\`\`powershell
Restart-Computer -ComputerName {{server}}
\`\`\`
`;

describe("Platzhalter", () => {
  it("lists what to ask for, each once, without the automatic ones", () => {
    expect(placeholders(TEMPLATE)).toEqual(["Server", "Ticket"]);
    expect(placeholders("Nichts hier, auch kein {{}} oder { {x} }")).toEqual([]);
  });

  it("fills in everywhere, also in code, and keeps what has no value", () => {
    const now = new Date(2026, 11, 10, 9, 5);
    const out = fill(TEMPLATE, { ...automaticValues("Rick", "Neustart srv-01", now), Server: "srv-01", Ticket: " " });
    expect(out).toContain("# Neustart srv-01");
    expect(out).toContain("Server: srv-01, Ticket {{ Ticket }}, angelegt am 10.12.2026 von Rick");
    expect(out).toContain("-ComputerName srv-01");
    expect(fill("{{Uhrzeit}} {{Jahr}}", automaticValues("", "", now))).toBe("09:05 2026");
  });
});
