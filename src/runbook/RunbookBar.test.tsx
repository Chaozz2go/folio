import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import type { PageHeaderContext } from "../book/PaperEditor";
import { RunbookBar, removeField } from "./RunbookBar";

const ctxWith = (frontMatter: string): PageHeaderContext => ({
  frontMatter,
  setFrontMatter: vi.fn(),
  editable: true,
  editor: new Editor({ extensions: createExtensions({ resolveImage: (s) => s }) }),
  reload: vi.fn(),
});

describe("RunbookBar", () => {
  afterEach(cleanup);

  it("shows nothing on ordinary pages", () => {
    const { container } = render(<RunbookBar ctx={ctxWith("")} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows systems, owner and when it last worked, and edits them", () => {
    const ctx = ctxWith(
      "---\nart: runbook\nsysteme: Shibboleth\nverantwortlich: Chris\ngeprueft: 2026-11-28\ngeprueft_bei: INC-2026-0041\n---\n",
    );
    render(
      <RunbookBar
        ctx={ctx}
        info={{ pageId: "x", title: "S", systems: ["Shibboleth"], owner: "Chris", checked: "", checkedIn: "", uses: 3 }}
      />,
    );
    expect(screen.getByText(/Im Einsatz geprüft am 28.11.2026 \(INC-2026-0041\)/)).toBeInTheDocument();
    expect(screen.getByText(/3 Incidents mit diesem System/)).toBeInTheDocument();
    const systems = screen.getByLabelText("Systeme");
    fireEvent.change(systems, { target: { value: "Shibboleth,  LDAP ," } });
    fireEvent.blur(systems);
    expect(vi.mocked(ctx.setFrontMatter).mock.calls[0][0]).toContain("systeme: Shibboleth, LDAP\n");
    fireEvent.click(screen.getByRole("button", { name: /Kein Runbook mehr/ }));
    // only after asking
    expect(vi.mocked(ctx.setFrontMatter).mock.calls).toHaveLength(1);
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Runbook-Markierung entfernen" })).getByRole("button", { name: "Markierung entfernen" }),
    );
    expect(vi.mocked(ctx.setFrontMatter).mock.calls[1][0]).not.toContain("art:");
  });

  it("drops an empty front matter", () => {
    expect(removeField("---\nart: runbook\n---\n", "art")).toBe("");
    expect(removeField("---\nart: runbook\nsysteme: VPN\n---\n", "art")).toBe("---\nsysteme: VPN\n---\n");
  });
});
