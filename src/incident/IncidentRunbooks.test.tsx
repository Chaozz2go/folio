import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import * as shelfApi from "../api/shelf";
import { createExtensions } from "../editor/extensions";
import { parseMarkdown, serializeEditor } from "../editor/markdown";
import { IncidentBar } from "./IncidentBar";
import type { PageHeaderContext } from "../book/PaperEditor";
import type { Runbook } from "../api/types";

vi.mock("../api/shelf", () => ({
  appendTimeline: vi.fn(),
  incidentChecklist: vi.fn(),
  readPage: vi.fn(),
  writePage: vi.fn(),
  markRunbookChecked: vi.fn(),
  listRunbooks: vi.fn(),
}));
vi.mock("../state/AppState", () => ({ useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);

const FM =
  "---\nnummer: INC-2026-0007\nstatus: beobachten\nprioritaet: P2\nsysteme: Shibboleth, VPN\nbeginn: 2026-12-01 14:02\nbehoben: 2026-12-01 15:00\n---\n";
const SHIB: Runbook = {
  pageId: "IT/01 Dienste/03 Shibboleth.md",
  title: "Shibboleth",
  systems: ["Shibboleth", "LDAP"],
  owner: "Chris",
  checked: "",
  checkedIn: "",
  uses: 2,
};
let editor: Editor;

const MAIL: Runbook = {
  pageId: "IT/01 Dienste/05 Mailserver.md",
  title: "Mailserver",
  systems: ["Exchange"],
  owner: "Anna",
  checked: "",
  checkedIn: "",
  uses: 0,
};

function setup(fm = FM, runbooks: Runbook[] = [SHIB], editable = true) {
  editor = new Editor({
    extensions: createExtensions({ resolveImage: (s) => s }),
    content: parseMarkdown(
      "# T\n\n## Zeitlinie\n\n- **1** a\n\n## Maßnahmen\n\n- [ ] Betroffene informieren\n\n## Folgeaufgaben\n\n- [ ] Ursache klären — Anna\n",
    ),
  });
  const ctx: PageHeaderContext = { frontMatter: fm, setFrontMatter: vi.fn(), editable, editor, reload: vi.fn() };
  const onOpenPage = vi.fn();
  const onCreateRunbook = vi.fn();
  render(
    <IncidentBar
      ctx={ctx}
      pageId="I/02 2026/07 X.md"
      bookId="I"
      title="INC-2026-0007 Login"
      userName="Chris"
      runbooks={runbooks}
      onOpenPage={onOpenPage}
      onCreateRunbook={onCreateRunbook}
      onError={vi.fn()}
    />,
  );
  return { onOpenPage, onCreateRunbook, ctx };
}

describe("IncidentBar with runbooks", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  it("offers the runbook of a chosen system and one to create for the others", () => {
    const { onOpenPage, onCreateRunbook } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Runbook Shibboleth/ }));
    expect(onOpenPage).toHaveBeenCalledWith(SHIB.pageId);
    expect(screen.getByText("Kein Runbook für VPN")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "anlegen" }));
    expect(onCreateRunbook).toHaveBeenCalledWith("VPN");
  });

  it("lets one pick any runbook from a searchable list", () => {
    const { ctx } = setup(FM, [SHIB, MAIL]);
    fireEvent.click(screen.getByRole("button", { name: "Runbook wählen…" }));
    const list = screen.getByRole("dialog", { name: "Runbook wählen" });
    // the one already there through its system is not offered again
    expect(within(list).queryByRole("option", { name: /Shibboleth/ })).toBeNull();
    fireEvent.change(within(list).getByRole("searchbox", { name: "Runbook suchen" }), { target: { value: "exch" } });
    fireEvent.click(within(list).getByRole("option", { name: /Mailserver/ }));
    expect(ctx.setFrontMatter).toHaveBeenCalledWith(expect.stringContaining("runbooks: Mailserver"));
    expect(screen.queryByRole("dialog", { name: "Runbook wählen" })).toBeNull();
  });

  it("keeps a runbook whose title has a comma whole", () => {
    const BACKUP: Runbook = { ...MAIL, pageId: "IT/01 Dienste/06 Backup, Restore.md", title: "Backup, Restore", systems: ["Veeam"] };
    const { ctx } = setup(FM.replace("systeme:", "runbooks: Mailserver\nsysteme:"), [SHIB, MAIL, BACKUP]);
    fireEvent.click(screen.getByRole("button", { name: "Runbook wählen…" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Runbook wählen" })).getByRole("option", { name: /Backup, Restore/ }));
    expect(ctx.setFrontMatter).toHaveBeenCalledWith(expect.stringContaining("runbooks: Mailserver | Backup, Restore\n"));
  });

  it("shows a chosen runbook, and one that is gone, each removable", () => {
    const { ctx, onOpenPage } = setup(FM.replace("systeme:", "runbooks: Mailserver | Alt\nsysteme:"), [SHIB, MAIL]);
    fireEvent.click(screen.getByRole("button", { name: "Runbook Mailserver" }));
    expect(onOpenPage).toHaveBeenCalledWith(MAIL.pageId);
    expect(screen.getByText("Runbook „Alt“ gibt es nicht mehr")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Runbook „Alt“ entfernen" }));
    expect(ctx.setFrontMatter).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Runbook entfernen" })).getByRole("button", { name: "Entfernen" }));
    expect(ctx.setFrontMatter).toHaveBeenLastCalledWith(expect.stringContaining("runbooks: Mailserver\n"));
    // taking a runbook off the incident asks first
    fireEvent.click(screen.getByRole("button", { name: "Runbook „Mailserver“ entfernen" }));
    expect(ctx.setFrontMatter).toHaveBeenCalledTimes(1);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Runbook entfernen" })).getByRole("button", { name: "Entfernen" }));
    expect(ctx.setFrontMatter).toHaveBeenLastCalledWith(expect.not.stringContaining("Mailserver"));
  });

  it("takes the runbook's checklist into the measures, once", async () => {
    api.readPage.mockResolvedValue("---\nart: runbook\n---\n# S\n\n- [x] IdP erreichbar\n- [ ] Betroffene informieren\n");
    setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Checkliste übernehmen/ }));
    });
    const md = serializeEditor(editor);
    expect(md).toContain("- [ ] Betroffene informieren\n- [ ] IdP erreichbar\n");
    expect(md).toContain("Checkliste aus Runbook [Shibboleth](../../IT/01%20Dienste/03%20Shibboleth.md) übernommen (1 Punkt)");
    expect(screen.getByRole("status")).toHaveTextContent("1 Punkt aus „Shibboleth“");
  });

  it("takes the checklist also while the incident is only being read", async () => {
    const INCIDENT = `${FM}# T\n\n## Zeitlinie\n\n- **1** a\n\n## Maßnahmen\n\n- [ ] Betroffene informieren\n\n## Folgeaufgaben\n\n- [ ] Ursache klären — Anna\n`;
    api.readPage.mockImplementation((id: string) =>
      Promise.resolve(
        id === SHIB.pageId ? "---\nart: runbook\n---\n# S\n\n- [x] IdP erreichbar\n- [ ] Betroffene informieren\n" : INCIDENT,
      ),
    );
    const { ctx } = setup(FM, [SHIB], false);
    const take = screen.getByRole("button", { name: /Checkliste übernehmen/ });
    expect(take).toBeEnabled();
    await act(async () => {
      fireEvent.click(take);
    });
    expect(api.writePage).toHaveBeenCalledWith(
      "I/02 2026/07 X.md",
      expect.stringContaining("## Maßnahmen\n\n- [ ] Betroffene informieren\n- [ ] IdP erreichbar\n\n## Folgeaufgaben"),
    );
    expect(api.appendTimeline).toHaveBeenCalledWith(
      "I/02 2026/07 X.md",
      "Checkliste aus Runbook [Shibboleth](../../IT/01%20Dienste/03%20Shibboleth.md) übernommen (1 Punkt)",
      "massnahme",
      false,
      expect.any(Date),
    );
    expect(ctx.reload).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("1 Punkt aus „Shibboleth“");
  });

  it("fills the runbook's placeholders with the incident's values", async () => {
    api.readPage.mockResolvedValue("---\nart: runbook\n---\n# S\n\n- [ ] Logs von {{System}} für {{Incident}} sichern\n");
    setup();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Checkliste übernehmen/ }));
    });
    expect(serializeEditor(editor)).toContain("- [ ] Logs von Shibboleth, VPN für INC-2026-0007 sichern\n");
  });

  it("asks after the incident whether the runbook worked", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Phase"), { target: { value: "nachbereitung" } });
    const ask = screen.getByRole("dialog", { name: "Runbooks prüfen" });
    fireEvent.click(within(ask).getByRole("button", { name: "Ja, hat funktioniert" }));
    await act(async () => {
      fireEvent.click(within(ask).getByRole("button", { name: "Übernehmen" }));
    });
    expect(api.markRunbookChecked).toHaveBeenCalledWith(SHIB.pageId, "INC-2026-0007");
    expect(serializeEditor(editor)).toContain("hat funktioniert (im Einsatz geprüft)");
  });

  it("a runbook that needs fixing becomes a follow-up task", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Phase"), { target: { value: "abgeschlossen" } });
    fireEvent.click(screen.getByRole("button", { name: "Korrektur nötig" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    });
    expect(api.markRunbookChecked).not.toHaveBeenCalled();
    expect(serializeEditor(editor)).toContain(
      "- [ ] Ursache klären — Anna\n- [ ] Runbook [Shibboleth](../../IT/01%20Dienste/03%20Shibboleth.md) korrigieren — Chris\n",
    );
  });
});
