// @vitest-environment node
import { describe, expect, it } from "vitest";
import { headingCounts, splitAtLevel, splitIntoChapters, splitOptions, suggestedOption } from "./split";

const DOC = `Vorwort ohne Überschrift.

# Netzwerk

Einleitung zum Netz.

## Router

Steht im **Keller**.

\`\`\`bash
# kein Kapitel, nur ein Kommentar
\`\`\`

## Switch

Im Flur.

### Ports

24 Stück.

# Server

## Hosts

Zwei.
`;

describe("splitting a long page", () => {
  it("counts headings outside code blocks", () => {
    expect(headingCounts(DOC)).toEqual([2, 3, 1]);
  });

  it("makes a page per heading 1", () => {
    const pages = splitAtLevel(DOC, 1, "Doku");
    expect(pages.map((p) => p.title)).toEqual(["Doku", "Netzwerk", "Server"]);
    expect(pages[0].markdown).toBe("Vorwort ohne Überschrift.\n");
    expect(pages[1].markdown).toMatch(/^# Netzwerk\n\nEinleitung zum Netz\.\n\n## Router\n/);
    expect(pages[1].markdown).toContain("# kein Kapitel, nur ein Kommentar");
    expect(pages[1].markdown.endsWith("24 Stück.\n")).toBe(true);
  });

  it("makes a page per heading 1 and 2", () => {
    const pages = splitAtLevel(DOC, 2, "Doku");
    expect(pages.map((p) => p.title)).toEqual(["Doku", "Netzwerk", "Router", "Switch", "Server", "Hosts"]);
    expect(pages[3].markdown).toBe("## Switch\n\nIm Flur.\n\n### Ports\n\n24 Stück.\n");
    // "# Server" has no text of its own but stays a page, so its title is not lost.
    expect(pages[4].markdown).toBe("# Server\n");
  });

  it("keeps all the text", () => {
    for (const level of [1, 2, 3] as const) {
      const joined = splitAtLevel(DOC, level, "Doku")
        .map((p) => p.markdown)
        .join("\n");
      expect(joined.replace(/\s+/g, " ").trim()).toBe(DOC.replace(/\s+/g, " ").trim());
    }
  });

  it("makes chapters of heading 1 with pages of heading 2", () => {
    const { intro, chapters } = splitIntoChapters(DOC, "Doku");
    expect(intro).toEqual({ title: "Doku", markdown: "Vorwort ohne Überschrift.\n" });
    expect(chapters.map((c) => c.title)).toEqual(["Netzwerk", "Server"]);
    expect(chapters[0].pages.map((p) => p.title)).toEqual(["Netzwerk", "Router", "Switch"]);
    expect(chapters[0].pages[0].markdown).toBe("Einleitung zum Netz.\n");
    expect(chapters[1].pages.map((p) => p.title)).toEqual(["Hosts"]);
  });

  it("takes Markdown out of heading titles", () => {
    expect(splitAtLevel("# **Netz** und [Server](x.md)\n\na\n", 1, "D")[0].title).toBe("Netz und Server");
  });

  it("offers the ways that give more than one page", () => {
    const options = splitOptions(DOC, "Doku");
    expect(options.map((o) => [o.label, o.pages, o.chapters])).toEqual([
      ["Eine Seite je Überschrift 1", 3, 0],
      ["Eine Seite je Überschrift 1 und 2", 6, 0],
      ["Eine Seite je Überschrift 1, 2 und 3", 7, 0],
      ["Kapitel je Überschrift 1, darin eine Seite je Überschrift 2", 5, 2],
    ]);
    expect(splitOptions(DOC, "Doku", false).some((o) => o.mode.kind === "chapters")).toBe(false);
  });

  it("offers heading 2 when a document only has those (and its title as heading 1)", () => {
    const md = "# Handbuch\n\n## Teil A\n\na\n\n## Teil B\n\nb\n";
    expect(splitOptions(md, "D").map((o) => o.label)).toEqual(["Eine Seite je Überschrift 1 und 2"]);
    expect(splitOptions("Nur Text.\n\nNoch mehr.\n", "D")).toEqual([]);
  });

  it("suggests pages of a readable size", () => {
    const options = splitOptions(DOC, "Doku");
    expect(suggestedOption(DOC, options)).toBe(0);
    const long = DOC.replace("Im Flur.", "x".repeat(80_000));
    expect(options[suggestedOption(long, splitOptions(long, "Doku"))].mode).toEqual({ kind: "pages", level: 2 });
  });
});
