import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Toolbar } from "./Toolbar";

let editor: Editor | null = null;
afterEach(() => {
  cleanup();
  editor?.destroy();
});

const TABLE = "<table><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></table><p>danach</p>";

function setup() {
  editor = new Editor({
    extensions: [StarterKit, Table.configure({ resizable: false }), TableRow, TableHeader, TableCell],
    content: TABLE,
  });
  render(
    <Toolbar editor={editor} onInsertImage={vi.fn()} onInsertFile={vi.fn()} onInsertReference={vi.fn()} onShowHistory={vi.fn()} />,
  );
  return editor;
}

const rows = (e: Editor) => e.view.dom.querySelectorAll("tr").length;
const cols = (e: Editor) => e.view.dom.querySelector("tr")!.children.length;

describe("table tools", () => {
  it("only show up inside a table", async () => {
    const e = setup();
    act(() => void e.commands.setTextSelection(e.state.doc.content.size - 2));
    expect(screen.queryByRole("button", { name: "Zeile darunter einfügen" })).toBeNull();
    act(() => void e.commands.setTextSelection(4));
    expect(await screen.findByRole("button", { name: "Zeile darunter einfügen" })).toBeInTheDocument();
  });

  it("add and remove rows and columns, toggle the header and delete the table", async () => {
    const e = setup();
    act(() => void e.commands.setTextSelection(4));
    const click = (name: string) => act(() => fireEvent.click(screen.getByRole("button", { name })));
    await screen.findByRole("button", { name: "Zeile darunter einfügen" });
    click("Zeile darunter einfügen");
    expect(rows(e)).toBe(3);
    click("Spalte rechts einfügen");
    expect(cols(e)).toBe(3);
    click("Spalte löschen");
    expect(cols(e)).toBe(2);
    click("Zeile löschen");
    expect(rows(e)).toBe(2);
    const headers = e.view.dom.querySelectorAll("th").length;
    click("Kopfzeile ein/aus");
    expect(e.view.dom.querySelectorAll("th").length).not.toBe(headers);
    click("Tabelle löschen");
    expect(e.view.dom.querySelector("table")).toBeNull();
  });
});
