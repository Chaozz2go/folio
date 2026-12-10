import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import {
  addMissingTasks,
  addMissingTasksToMarkdown,
  duration,
  entryHead,
  insertTimelineEntries,
  parseEntry,
  phaseOf,
  readFields,
  readSystems,
  showStamp,
  statusMessage,
  timeToFix,
  timelineAdditions,
  timelineLine,
  withFieldTable,
  writeField,
} from "./incident";

const FM = "---\nnummer: INC-2026-0001\nstatus: untersuchen\nprioritaet: P1\nbeginn: 2026-12-01 14:02\nbehoben: \n---\n";

describe("incident fields", () => {
  it("reads and writes front matter fields, keeping the rest", () => {
    expect(readFields(FM).prioritaet).toBe("P1");
    const fm = writeField(writeField(FM, "status", "behoben"), "leitung", "Anna\nB");
    expect(fm).toBe(
      "---\nnummer: INC-2026-0001\nstatus: behoben\nprioritaet: P1\nbeginn: 2026-12-01 14:02\nbehoben: \nleitung: Anna B\n---\n",
    );
    expect(writeField("", "status", "offen")).toBe("---\nstatus: offen\n---\n");
    // older incidents
    const old = readFields("---\nverantwortlich: Tom\nende: 2026-01-01 10:00\n---\n");
    expect(old.leitung).toBe("Tom");
    expect(old.behoben).toBe("2026-01-01 10:00");
  });

  it("understands old states and measures the time to fix", () => {
    expect(phaseOf("offen")).toBe("untersuchen");
    expect(phaseOf("gelöst")).toBe("beobachten");
    expect(phaseOf("behoben")).toBe("beobachten");
    expect(phaseOf("geschlossen")).toBe("abgeschlossen");
    expect(phaseOf("Nachbereitung")).toBe("nachbereitung");
    expect(duration(83 * 60_000)).toBe("1 Std. 23 Min.");
    expect(duration(12 * 60_000)).toBe("12 Min.");
    expect(duration((2 * 24 + 3) * 3_600_000)).toBe("2 Tage 3 Std.");
    expect(timeToFix({ beginn: "2026-12-01 14:02", behoben: "2026-12-01 15:25" })).toBe(83 * 60_000);
    expect(timeToFix({})).toBeNull();
    expect(showStamp("2026-12-01 14:02")).toBe("01.12.2026 14:02");
  });
});

describe("timeline entries", () => {
  it("keep their lines; lists stay lists, other lines that look like Markdown stay text", () => {
    const d = new Date(2026, 11, 1, 9, 5);
    const line = timelineLine("Anna", "erste\n\n- zweite\n#3\n1. vier\n![Screenshot 09:05](../bilder/s.png)", d);
    expect(line).toBe("**01.12. 09:05** Anna: erste\n\n  - zweite\n\n  #3\n\n  1. vier\n\n  ![Screenshot 09:05](../bilder/s.png)");
    // one entry in the timeline, the list and the picture inside it
    const doc = parseMarkdown(`## Zeitlinie\n\n- ${line}\n`) as { content: { type: string; content?: unknown[] }[] };
    const list = doc.content.find((n) => n.type === "bulletList")!;
    expect(list.content).toHaveLength(1);
    expect(JSON.stringify(list)).toContain('"type":"image"');
    expect(JSON.stringify(list)).toContain('"type":"orderedList"');
    expect(JSON.stringify(list)).toContain('"text":"zweite"');
  });

  it("take over lists from Word, Outlook and the like, with their levels", () => {
    const d = new Date(2026, 11, 1, 9, 5);
    const pasted = "Geprüft:\n•\tFirewall\no\tRegel 12\n•\tDNS\n  - Forwarder\nDanach neu gestartet\n1) eins\n2) zwei";
    expect(timelineLine("Anna", pasted, d)).toBe(
      "**01.12. 09:05** Anna: Geprüft:\n\n  - Firewall\n    - Regel 12\n  - DNS\n    - Forwarder\n\n  Danach neu gestartet\n\n  1. eins\n  2. zwei",
    );
    // A list right at the start: the entry's own line stays free.
    expect(timelineLine("Anna", "- a\n- b", d)).toBe("**01.12. 09:05** Anna:\n\n  - a\n  - b");
    // Not a list: "o weiter", "-> x", "+1"
    expect(timelineLine("Anna", "a\no weiter\n-> x\n+1", d)).toBe("**01.12. 09:05** Anna: a  \n  o weiter  \n  -> x  \n  +1");
    const doc = parseMarkdown(`## Zeitlinie\n\n- ${timelineLine("Anna", pasted, d)}\n- **2** b\n`) as {
      content: { type: string; content?: unknown[] }[];
    };
    expect(doc.content.find((n) => n.type === "bulletList")!.content).toHaveLength(2);
  });

  it("escape only what would really start Markdown of its own", () => {
    const d = new Date(2026, 11, 1, 9, 5);
    const line = timelineLine("Anna", "a\n**Ursache:** DNS\n-> weiter\n#3 offen\n+1\n# Titel\n```\n---", d);
    expect(line).toBe(
      "**01.12. 09:05** Anna: a  \n  **Ursache:** DNS  \n  -> weiter  \n  #3 offen  \n  +1  \n  \\# Titel  \n  \\```  \n  \\---",
    );
  });

  it("are taken over whole into an open editor, also with more lines", () => {
    const base = "# T\n\n## Zeitlinie\n\n- **1** a\n\n## Ursache\n\nx\n";
    const theirs = base.replace("- **1** a\n", "- **1** a\n- **2** b  \n  zweite  \n  ![Screenshot](../bilder/s.png)\n- **3** c\n");
    expect(timelineAdditions(base, theirs)).toEqual(["**2** b  \n  zweite  \n  ![Screenshot](../bilder/s.png)", "**3** c"]);
    // With a list inside: the blank lines that hold it together stay.
    const listed = base.replace("- **1** a\n", "- **1** a\n- **2** b\n\n  - x\n  - y\n\n  danach\n- **3** c\n");
    expect(timelineAdditions(base, listed)).toEqual(["**2** b\n\n  - x\n  - y\n\n  danach", "**3** c"]);
  });

  it("a line starting with # inside an entry does not end the timeline", () => {
    const body =
      "## Zeitlinie\n\n- **01.12. 09:05** Anna · ausgeblendet: geheim  \nPasswort 1234  \n#4711 eröffnet\n- **01.12. 09:10** Max: offen\n- **01.12. 09:20** Anna · ausgeblendet: auch geheim  \n  weiter geheim\n\n## Ursache\n\nDNS\n";
    const out = withFieldTable(FM, body);
    expect(out).not.toContain("geheim");
    expect(out).not.toContain("1234");
    expect(out).not.toContain("#4711");
    expect(out).toContain("Max: offen");
    expect(out).toContain("DNS");
    const msg = statusMessage(readFields(FM), "INC-2026-0001 Mail", body.replace(/ · ausgeblendet/g, ""));
    expect(msg).toContain("auch geheim");
  });

  it("are written and read with kind and marks", () => {
    const d = new Date(2026, 11, 1, 9, 5);
    expect(timelineLine("Anna", " Server neu\ngestartet ", d)).toBe("**01.12. 09:05** Anna: Server neu  \n  gestartet");
    expect(timelineLine("Anna", "Neustart", d, "massnahme", true)).toBe("**01.12. 09:05** Anna · Maßnahme · wichtig: Neustart");
    const e = parseEntry("01.12. 09:05 Anna · Maßnahme · ausgeblendet: Neustart: jetzt")!;
    expect(e).toMatchObject({
      time: "01.12. 09:05",
      user: "Anna",
      kind: "massnahme",
      important: false,
      hidden: true,
      text: "Neustart: jetzt",
    });
    expect("01.12. 09:05 Anna · Maßnahme · ausgeblendet: x".slice(e.headFrom, e.headTo)).toBe("Anna · Maßnahme · ausgeblendet");
    expect(entryHead({ ...e, important: true, hidden: false })).toBe("Anna · Maßnahme · wichtig");
    expect(parseEntry("Nur ein Satz: ohne Zeit")).toBeNull();
  });

  const base = "---\nnummer: X\n---\n# T\n\n## Zeitlinie\n\n- **1** a\n\n## Ursache\n\nx\n";
  it("recognizes entries others added at the end of the timeline", () => {
    const theirs = base.replace("- **1** a\n", "- **1** a\n- **2** b\n- **3** c\n");
    expect(timelineAdditions(base, theirs)).toEqual(["**2** b", "**3** c"]);
    expect(timelineAdditions(base, base)).toBeNull();
    expect(timelineAdditions(base, base.replace("x\n", "y\n"))).toBeNull();
    expect(timelineAdditions(base, base.replace("x\n", "x\n- neu\n"))).toBeNull();
  });
});

describe("in the editor", () => {
  const editors: Editor[] = [];
  afterEach(() => editors.splice(0).forEach((e) => e.destroy()));
  const make = (md: string) => {
    const e = new Editor({ extensions: createExtensions({ resolveImage: (s) => s }), content: parseMarkdown(md) });
    editors.push(e);
    return e;
  };

  it("adds timeline entries at the end of the list, or starts it", () => {
    const e = make("# T\n\n## Zeitlinie\n\n- **1** a\n\n## Ursache\n\nx\n");
    insertTimelineEntries(e, ["**2** b"]);
    expect(serializeEditor(e)).toBe("# T\n\n## Zeitlinie\n\n- **1** a\n- **2** b\n\n## Ursache\n\nx\n");
    const f = make("# T\n\n## Zeitlinie\n\n## Ursache\n");
    insertTimelineEntries(f, ["b"]);
    expect(serializeEditor(f)).toBe("# T\n\n## Zeitlinie\n\n- b\n\n## Ursache\n");
    const g = make("# T\n");
    insertTimelineEntries(g, ["c"]);
    expect(serializeEditor(g)).toBe("# T\n\n## Zeitlinie\n\n- c\n");
  });

  it("adds only the missing checklist tasks", () => {
    const e = make("# T\n\n## Maßnahmen\n\n- [x] Leitung festlegen\n\n## Ursache\n");
    expect(addMissingTasks(e, ["- [ ] Leitung festlegen", "- [ ] Geschäftsführung informieren"])).toBe(1);
    expect(serializeEditor(e)).toBe("# T\n\n## Maßnahmen\n\n- [x] Leitung festlegen\n- [ ] Geschäftsführung informieren\n\n## Ursache\n");
    expect(addMissingTasks(e, ["- [ ] Leitung festlegen"])).toBe(0);
  });
});

describe("texts made from an incident", () => {
  const body =
    "# INC-2026-0001 Mail\n\n## Auswirkung\n\nAlle, kein **Mailversand**.\n\n## Zeitlinie\n\n- **01.12. 14:02** Tom: eröffnet\n- **01.12. 14:20** Anna · Maßnahme: Neustart\n- **01.12. 14:30** Anna · ausgeblendet: Kaffee\n";

  it("writes a status message", () => {
    const msg = statusMessage(
      { ...readFields(FM), systeme: "Exchange", kommunikation: "Chris" },
      "Mail",
      body,
      new Date(2026, 11, 1, 14, 35),
    );
    expect(msg).toBe(
      [
        "Störung INC-2026-0001: Mail",
        "Stand: Untersuchen · Priorität P1 (Kritisch)",
        "Betroffen: Exchange",
        "Auswirkung: Alle, kein Mailversand.",
        "Aktuell (01.12. 14:20): Neustart",
        "Nächste Meldung: gegen 15:05 Uhr",
        "Ansprechpartner: Chris",
      ].join("\n"),
    );
  });

  it("exports the fields as tables and leaves hidden entries out", () => {
    const out = withFieldTable(writeField(FM, "behoben", "2026-12-01 15:25"), body);
    expect(out).toMatch(/^# INC-2026-0001 Mail\n\n\| Phase \|/);
    expect(out).toContain("| Untersuchen | P1 | – | 01.12.2026 14:02 | 01.12.2026 15:25 | 1 Std. 23 Min. |");
    expect(out).toContain("| Leitung | Technik | Kommunikation |");
    expect(out).toContain("Neustart");
    expect(out).not.toContain("Kaffee");
    expect(withFieldTable("", "# Normal\n")).toBe("# Normal\n");
  });

  it("reads the systems page", () => {
    expect(
      readSystems("# Systeme\n\nText\n\n- [Exchange](../../IT/01%20A/01%20Mail.md)\n- VPN\n- [Firewall](<../../IT/x y.md>)\n"),
    ).toEqual([
      { name: "Exchange", href: "../../IT/01%20A/01%20Mail.md" },
      { name: "VPN", href: null },
      { name: "Firewall", href: "../../IT/x y.md" },
    ]);
  });
});

describe("addMissingTasksToMarkdown", () => {
  it("adds what is missing below the measures' tasks", () => {
    const md = "# T\n\n## Maßnahmen\n\n- [x] **Betroffene** informieren\n\n## Folgeaufgaben\n\n- [ ] x\n";
    const r = addMissingTasksToMarkdown(md, ["- [ ] Betroffene informieren", "- [ ] Logs sichern", "- [ ] Logs sichern"]);
    expect(r.added).toBe(1);
    expect(r.md).toBe("# T\n\n## Maßnahmen\n\n- [x] **Betroffene** informieren\n- [ ] Logs sichern\n\n## Folgeaufgaben\n\n- [ ] x\n");
  });

  it("starts a list in an empty section, and makes a missing one", () => {
    expect(addMissingTasksToMarkdown("# T\n\n## Maßnahmen\n\n## Folgeaufgaben\n", ["- [ ] a"]).md).toBe(
      "# T\n\n## Maßnahmen\n\n- [ ] a\n\n## Folgeaufgaben\n",
    );
    expect(addMissingTasksToMarkdown("# T\n\nText\n", ["- [ ] a"]).md).toBe("# T\n\nText\n\n## Maßnahmen\n\n- [ ] a\n");
  });

  it("changes nothing when all tasks are there", () => {
    const md = "# T\n\n## Maßnahmen\n\n- [ ] a\n";
    expect(addMissingTasksToMarkdown(md, ["- [ ] A"])).toEqual({ md, added: 0 });
  });
});
