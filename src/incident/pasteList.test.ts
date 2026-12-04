import { describe, expect, it } from "vitest";
import { listsFromHtml } from "./pasteList";
import { listLine } from "./incident";

describe("pasting lists into a timeline entry", () => {
  it("keeps the points and levels of a list from a web page, Teams or a mail", () => {
    const html =
      "<meta charset='utf-8'><p>Geprüft:</p><ul><li>Firewall<ul><li>Regel <b>12</b></li></ul></li><li>DNS</li></ul><p>Danach:</p><ol><li>eins</li><li>zwei</li></ol>";
    expect(listsFromHtml(html)).toBe("Geprüft:\n- Firewall\n  - Regel 12\n- DNS\nDanach:\n1. eins\n2. zwei");
  });

  it("leaves pastes without a list to the plain text", () => {
    expect(listsFromHtml("<p>nur <b>Text</b></p>")).toBeNull();
    expect(listsFromHtml("")).toBeNull();
  });

  it("knows Word's plain list text", () => {
    expect(listLine("·         Firewall")).toEqual({ level: 0, md: "- Firewall" });
    expect(listLine("o   Regel 12")).toEqual({ level: 1, md: "- Regel 12" });
    expect(listLine("o weiter so")).toBeNull();
  });
});
