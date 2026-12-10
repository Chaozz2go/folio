// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseMarkdown, serializeMarkdown } from "./markdown";

const roundTrip = (md: string) => serializeMarkdown(parseMarkdown(md));

describe("notice boxes", () => {
  it("reads GitHub alerts as boxes and writes them back unchanged", () => {
    for (const md of [
      "> [!WARNING]\n> Vor dem **Neustart** sichern.\n",
      "> [!NOTE]\n> Erster Absatz\n>\n> Zweiter Absatz\n",
      "> [!TIP]\n> - eins\n> - zwei\n",
    ]) {
      expect(roundTrip(md)).toBe(md);
    }
    const json = JSON.stringify(parseMarkdown("> [!CAUTION]\n> Achtung\n"));
    expect(json).toContain('"callout":"caution"');
    expect(json).not.toContain("[!CAUTION]");
  });

  it("keeps plain quotes plain", () => {
    expect(roundTrip("> Ein Zitat.\n")).toBe("> Ein Zitat.\n");
    expect(JSON.stringify(parseMarkdown("> Ein Zitat.\n"))).toContain('"callout":null');
  });

  it("understands lower case and a marker on its own", () => {
    expect(JSON.stringify(parseMarkdown("> [!important]\n"))).toContain('"callout":"important"');
    expect(roundTrip("> [!important]\n")).toBe("> [!IMPORTANT]\n>\n");
  });
});
