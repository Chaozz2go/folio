// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hrefFor, newRunbookMarkdown, runbookTasks, runbooksFor } from "./runbook";
import type { Runbook } from "../api/types";

const rb = (title: string, systems: string[]): Runbook => ({
  pageId: `H/01 K/${title}.md`,
  title,
  systems,
  owner: "",
  checked: "",
  checkedIn: "",
  uses: 0,
});

describe("runbooks", () => {
  it("links to a page like the backend does", () => {
    expect(hrefFor("I/02 2026/07 X.md", "IT-Handbuch/01 Dienste/03 Shibboleth (IdP).md")).toBe(
      "../../IT-Handbuch/01%20Dienste/03%20Shibboleth%20%28IdP%29.md",
    );
  });

  it("climbs out of a Regal", () => {
    expect(hrefFor("2025/Max/01 K/01 S.md", "IT/01 K/03 Shib.md")).toBe("../../../IT/01%20K/03%20Shib.md");
  });

  it("finds the runbooks of the chosen systems and the systems without one", () => {
    const all = [rb("Shibboleth", ["Shibboleth", "LDAP"]), rb("Mail", ["Exchange"])];
    const { found, missing } = runbooksFor(all, ["ldap", "VPN"]);
    expect(found.map((r) => r.title)).toEqual(["Shibboleth"]);
    expect(missing).toEqual(["VPN"]);
  });

  it("takes the checklist without ticks, nesting and code", () => {
    const md =
      "---\nart: runbook\n---\n# X\n\n- [x] IdP erreichbar\n  - [ ] LDAP-Bind geprüft\n- Hinweis\n\n```\n- [ ] kein Punkt\n```\n1. [ ] Testkonto anmelden\n";
    expect(runbookTasks(md)).toEqual(["- [ ] IdP erreichbar", "- [ ] LDAP-Bind geprüft", "- [ ] Testkonto anmelden"]);
  });

  it("starts a new runbook with its fields and steps", () => {
    const md = newRunbookMarkdown("VPN", "VPN", "Anna");
    expect(md).toMatch(/^---\nart: runbook\nsysteme: VPN\nverantwortlich: Anna\n---\n# VPN\n/);
    expect(runbookTasks(md)).toHaveLength(2);
  });
});
