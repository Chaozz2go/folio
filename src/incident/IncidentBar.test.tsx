import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import * as shelfApi from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import { IncidentBar } from "./IncidentBar";
import type { PageHeaderContext } from "../book/PaperEditor";

vi.mock("../api/shelf", () => ({ appendTimeline: vi.fn(), incidentChecklist: vi.fn(), saveImage: vi.fn(), saveFile: vi.fn() }));
const api = vi.mocked(shelfApi);

const FM =
  "---\nnummer: INC-2026-0001\nstatus: untersuchen\nprioritaet: P3\nsysteme: Exchange\nbeginn: 2026-12-01 14:02\nbehoben: \nleitung: Anna\ntechnik: \nkommunikation: \n---\n";
let editor: Editor;

function setup(opts: { editable?: boolean; blockedBy?: string; readOnly?: boolean } = {}) {
  editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown("# T\n\n## Auswirkung\n\nAlle.\n\n## Zeitlinie\n\n- **1** a\n\n## Maßnahmen\n\n- [ ] Betroffene informieren\n"),
  });
  const ctx: PageHeaderContext = {
    frontMatter: FM,
    setFrontMatter: vi.fn(),
    editable: opts.editable ?? true,
    editor,
    reload: vi.fn().mockResolvedValue(undefined),
  };
  const onOpenRunbook = vi.fn();
  render(
    <IncidentBar
      ctx={ctx}
      pageId="I/02 2026/01 X.md"
      bookId="I"
      title="INC-2026-0001 Mail weg"
      userName="Chris"
      blockedBy={opts.blockedBy}
      readOnly={opts.readOnly}
      systems={[
        { name: "Exchange", href: "../../IT/Mail.md" },
        { name: "VPN", href: null },
      ]}
      onOpenRunbook={onOpenRunbook}
      onError={vi.fn()}
    />,
  );
  return { ctx, onOpenRunbook };
}
const lastFm = (ctx: PageHeaderContext) => {
  const calls = vi.mocked(ctx.setFrontMatter).mock.calls;
  return calls[calls.length - 1][0];
};

// Every test starts without a draft from the one before.
import { forgetDrafts } from "./EntryComposer";
afterEach(() => forgetDrafts());

describe("IncidentBar", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  it("moves through the phases and notes it in the timeline", () => {
    const { ctx } = setup();
    expect(screen.getByText("INC-2026-0001")).toBeInTheDocument();
    expect(screen.getByText(/läuft seit/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Dienst wiederhergestellt/ }));
    const fm = lastFm(ctx);
    expect(fm).toContain("status: beobachten");
    expect(fm).toMatch(/behoben: \d{4}-\d\d-\d\d \d\d:\d\d/);
    expect(serializeEditor(editor)).toMatch(/Chris · Entscheidung: Dienst wiederhergestellt\n/);
    // back to "Untersuchen" clears the time
    fireEvent.change(screen.getByLabelText("Phase"), { target: { value: "untersuchen" } });
  });

  it("takes over the lead and sets roles", () => {
    const { ctx } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Ich übernehme/ }));
    expect(lastFm(ctx)).toContain("leitung: Chris");
    expect(serializeEditor(editor)).toContain("Chris: Leitung übernommen");
    const tech = screen.getByLabelText("Technik");
    fireEvent.change(tech, { target: { value: "Max" } });
    fireEvent.blur(tech);
    expect(lastFm(ctx)).toContain("technik: Max");
  });

  it("raising the priority brings the checklist's missing tasks", async () => {
    api.incidentChecklist.mockResolvedValue(["- [ ] Betroffene informieren", "- [ ] Geschäftsführung informieren"]);
    const { ctx } = setup();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Priorität"), { target: { value: "P1" } });
    });
    expect(lastFm(ctx)).toContain("prioritaet: P1");
    expect(api.incidentChecklist).toHaveBeenCalledWith("I", "P1");
    const md = serializeEditor(editor);
    expect(md).toContain("- [ ] Betroffene informieren\n- [ ] Geschäftsführung informieren\n");
    expect(md.match(/Betroffene informieren/g)).toHaveLength(1);
  });

  it("offers the runbooks of the chosen systems", () => {
    const { onOpenRunbook } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Runbook Exchange/ }));
    expect(onOpenRunbook).toHaveBeenCalledWith("../../IT/Mail.md");
    expect(screen.queryByRole("button", { name: /Runbook VPN/ })).toBeNull();
  });

  it("writes entries with kind and mark into the editor while editing", async () => {
    setup();
    fireEvent.click(screen.getByRole("radio", { name: /Maßnahme/ }));
    fireEvent.click(screen.getByRole("button", { name: "Als wichtig markieren" }));
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    fireEvent.change(input, { target: { value: "Firewall geprüft" } });
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    expect(serializeEditor(editor)).toMatch(/Chris · Maßnahme · wichtig: Firewall geprüft\n/);
    expect(api.appendTimeline).not.toHaveBeenCalled();
    expect(input).toHaveValue("");
  });

  it("takes several lines: Shift+Enter breaks the line, Enter enters", () => {
    setup();
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    expect(input.tagName).toBe("TEXTAREA");
    fireEvent.change(input, { target: { value: "Firewall geprüft\n- Port 443 offen" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(serializeEditor(editor)).not.toContain("Firewall geprüft");
    fireEvent.keyDown(input, { key: "Enter" });
    const md = serializeEditor(editor);
    expect(md).toContain("Chris: Firewall geprüft");
    // A list stays a list, inside the entry.
    expect(md).toMatch(/\n {2,}- Port 443 offen/);
    expect(md).not.toContain("\\- Port");
  });

  it("pastes a screenshot into the entry and writes it with the text", async () => {
    api.saveImage.mockResolvedValue("../bilder/screenshot-1.png");
    api.appendTimeline.mockResolvedValue(undefined);
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    const shot = new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" });
    await act(async () => {
      fireEvent.paste(input, { clipboardData: { files: [shot], items: [], types: ["Files"], getData: () => "" } });
    });
    expect(api.saveImage).toHaveBeenCalledWith("I", expect.stringMatching(/^screenshot-.*\.png$/), expect.any(Uint8Array));
    expect(screen.getByRole("img", { name: /Screenshot/ })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Fehlermeldung im OWA" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Eintragen/ }));
    });
    expect(api.appendTimeline).toHaveBeenCalledWith(
      "I/02 2026/01 X.md",
      expect.stringMatching(/^Fehlermeldung im OWA\n!\[Screenshot \d\d:\d\d\]\(\.\.\/bilder\/screenshot-1\.png\)$/),
      null,
      false,
      expect.any(Date),
    );
    expect(screen.queryByRole("img", { name: /Screenshot/ })).toBeNull();
  });

  it("takes files of any kind (a log, a pcap) and writes a link to them with the entry", async () => {
    api.saveFile.mockResolvedValue("../dateien/capture.pcap");
    api.appendTimeline.mockResolvedValue(undefined);
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    const pcap = new File([new Uint8Array([212, 195, 178, 161])], "capture.pcap", { type: "" });
    await act(async () => {
      fireEvent.drop(input, { dataTransfer: { files: [pcap], types: ["Files"] } });
    });
    expect(api.saveFile).toHaveBeenCalledWith("I", "capture.pcap", expect.any(Uint8Array));
    expect(api.saveImage).not.toHaveBeenCalled();
    expect(screen.getByText("capture.pcap")).toBeInTheDocument();
    // Also by the paper clip, any type.
    expect(screen.getByLabelText("Datei oder Screenshot anhängen")).not.toHaveAttribute("accept");
    fireEvent.change(input, { target: { value: "Mitschnitt vom Core-Switch" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Eintragen/ }));
    });
    expect(api.appendTimeline).toHaveBeenCalledWith(
      "I/02 2026/01 X.md",
      "Mitschnitt vom Core-Switch\n[📎 capture.pcap](../dateien/capture.pcap)",
      null,
      false,
      expect.any(Date),
    );
    expect(screen.queryByText("capture.pcap")).toBeNull();
  });

  it("keeps the points of a list pasted from a web page or a mail", async () => {
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "Geprüft: " } });
    input.setSelectionRange(9, 9);
    const html = "<ul><li>Firewall<ul><li>Regel 12</li></ul></li><li>DNS</li></ul>";
    await act(async () => {
      fireEvent.paste(input, {
        clipboardData: {
          files: [],
          items: [],
          types: ["text/html", "text/plain"],
          getData: (t: string) => (t === "text/html" ? html : "Firewall\nRegel 12\nDNS"),
        },
      });
    });
    expect(input.value).toBe("Geprüft: \n- Firewall\n  - Regel 12\n- DNS");
  });

  it("pastes text, not a picture, when the clipboard holds both (Excel, Word)", async () => {
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    const bitmap = new File([new Uint8Array([1])], "image.png", { type: "image/png" });
    await act(async () => {
      fireEvent.paste(input, {
        clipboardData: {
          files: [bitmap],
          items: [],
          types: ["text/plain", "Files"],
          getData: (t: string) => (t === "text/plain" ? "A1\tB1" : ""),
        },
      });
    });
    expect(api.saveImage).not.toHaveBeenCalled();
  });

  it("does not enter while a picture is still being stored", async () => {
    let store: (href: string) => void = () => {};
    api.saveImage.mockImplementation(() => new Promise((r) => (store = r)));
    api.appendTimeline.mockResolvedValue(undefined);
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    fireEvent.change(input, { target: { value: "Fehlerbild" } });
    await act(async () => {
      fireEvent.paste(input, {
        clipboardData: {
          files: [new File([new Uint8Array([1])], "x.png", { type: "image/png" })],
          items: [],
          types: ["Files"],
          getData: () => "",
        },
      });
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(api.appendTimeline).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Eintragen/ })).toBeDisabled();
    await act(async () => store("../bilder/x.png"));
    expect(screen.getByRole("button", { name: /Eintragen/ })).not.toBeDisabled();
  });

  it("can remove a screenshot before entering, and enter a screenshot alone", async () => {
    api.saveImage.mockResolvedValueOnce("../bilder/a.png").mockResolvedValueOnce("../bilder/b.png");
    api.appendTimeline.mockResolvedValue(undefined);
    setup({ editable: false });
    const input = screen.getByLabelText("Neuer Eintrag in der Zeitlinie");
    const png = () => new File([new Uint8Array([1])], "x.png", { type: "image/png" });
    await act(async () => {
      fireEvent.paste(input, { clipboardData: { files: [png()], items: [], types: ["Files"], getData: () => "" } });
    });
    await act(async () => {
      fireEvent.paste(input, { clipboardData: { files: [png()], items: [], types: ["Files"], getData: () => "" } });
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Screenshot entfernen" })[0]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Eintragen/ }));
    });
    expect(api.appendTimeline).toHaveBeenCalledWith(
      "I/02 2026/01 X.md",
      expect.stringMatching(/^!\[Screenshot \d\d:\d\d\]\(\.\.\/bilder\/b\.png\)$/),
      null,
      false,
      expect.any(Date),
    );
  });

  it("while someone else edits: fields stay, entries go to the file", async () => {
    api.appendTimeline.mockResolvedValue(undefined);
    const { ctx } = setup({ editable: false, blockedBy: "Anna" });
    expect(screen.getByLabelText("Phase")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Behoben/ })).toBeNull();
    expect(screen.getByText(/Anna bearbeitet den Incident/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Kommunikation/ }));
    fireEvent.change(screen.getByLabelText("Neuer Eintrag in der Zeitlinie"), { target: { value: "Info verschickt" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Eintragen/ }));
    });
    expect(api.appendTimeline).toHaveBeenCalledWith("I/02 2026/01 X.md", "Info verschickt", "kommunikation", false, expect.any(Date));
    expect(ctx.reload).toHaveBeenCalled();
  });

  it("only shows the fields without write access", () => {
    setup({ editable: false, readOnly: true });
    expect(screen.getByLabelText("Phase")).toBeDisabled();
    expect(screen.queryByLabelText("Neuer Eintrag in der Zeitlinie")).toBeNull();
  });

  it("makes a status message to copy and can note it", () => {
    const { ctx } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Statusmeldung/ }));
    const dialog = screen.getByRole("dialog", { name: "Statusmeldung" });
    const text = within(dialog).getByLabelText("Text der Statusmeldung") as HTMLTextAreaElement;
    expect(text.value).toMatch(/^Störung INC-2026-0001: Mail weg\nStand: Untersuchen · Priorität P3/);
    expect(text.value).toContain("Auswirkung: Alle.");
    fireEvent.click(within(dialog).getByText("In Zeitlinie vermerken"));
    expect(serializeEditor(editor)).toContain("Chris · Kommunikation: Statusmeldung verschickt");
    expect(ctx.setFrontMatter).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
