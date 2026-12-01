import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import * as shelfApi from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import { IncidentBar } from "./IncidentBar";
import type { PageHeaderContext } from "../book/PaperEditor";

vi.mock("../api/shelf", () => ({ appendTimeline: vi.fn() }));
const api = vi.mocked(shelfApi);

const FM = "---\nnummer: INC-2026-0001\nstatus: offen\nprioritaet: P2\nsysteme: VPN\nbeginn: 2026-12-01 14:02\nende: \nverantwortlich: Anna\n---\n";
let editor: Editor;

function setup(editable: boolean, blockedBy?: string, readOnly = false) {
  editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown("# T\n\n## Zeitlinie\n\n- **1** a\n"),
  });
  const ctx: PageHeaderContext = {
    frontMatter: FM,
    setFrontMatter: vi.fn(),
    editable,
    editor,
    reload: vi.fn().mockResolvedValue(undefined),
  };
  render(<IncidentBar ctx={ctx} pageId="I/01 2026/01 X.md" userName="Chris" blockedBy={blockedBy} readOnly={readOnly} onError={vi.fn()} />);
  return ctx;
}

describe("IncidentBar", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  it("marks an incident solved: status, end time and a timeline entry", () => {
    const ctx = setup(true);
    expect(screen.getByText("INC-2026-0001")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Gelöst/ }));
    const fm = vi.mocked(ctx.setFrontMatter).mock.calls[0][0];
    expect(fm).toContain("status: gelöst");
    expect(fm).toMatch(/ende: \d{4}-\d\d-\d\d \d\d:\d\d/);
    expect(serializeEditor(editor)).toMatch(/- \*\*\d\d\.\d\d\. \d\d:\d\d\*\* Chris: Status: gelöst\n$/);
  });

  it("changes priority and owner", () => {
    const ctx = setup(true);
    fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "P1" } });
    expect(vi.mocked(ctx.setFrontMatter).mock.calls[0][0]).toContain("prioritaet: P1");
    const owner = screen.getByDisplayValue("Anna");
    fireEvent.change(owner, { target: { value: "Tom" } });
    fireEvent.blur(owner);
    expect(vi.mocked(ctx.setFrontMatter).mock.calls[1][0]).toContain("verantwortlich: Tom");
  });

  it("writes timeline entries into the editor while editing", () => {
    setup(true);
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    fireEvent.change(input, { target: { value: "Firewall geprüft" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(serializeEditor(editor)).toMatch(/Chris: Firewall geprüft\n$/);
    expect(api.appendTimeline).not.toHaveBeenCalled();
    expect(input).toHaveValue("");
  });

  it("while someone else edits: fields stay, entries go to the file", async () => {
    api.appendTimeline.mockResolvedValue(undefined);
    const ctx = setup(false, "Anna");
    expect(screen.getByLabelText("Status")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Gelöst/ })).toBeNull();
    expect(screen.getByText(/Anna bearbeitet den Incident/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Neuer Eintrag in der Zeitlinie"), { target: { value: "Neustart" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Eintragen/ }));
    });
    expect(api.appendTimeline).toHaveBeenCalledWith("I/01 2026/01 X.md", "Neustart");
    expect(ctx.reload).toHaveBeenCalled();
  });

  it("only shows the fields without write access", () => {
    setup(false, undefined, true);
    expect(screen.getByLabelText("Status")).toBeDisabled();
    expect(screen.queryByLabelText("Neuer Eintrag in der Zeitlinie")).toBeNull();
  });
});
