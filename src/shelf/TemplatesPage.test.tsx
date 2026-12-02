import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { TemplatesPage } from "./LibraryPages";

vi.mock("../api/shelf", () => ({
  listTemplates: vi.fn(),
  readTemplate: vi.fn(),
  saveTemplate: vi.fn(),
  renameTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
}));
vi.mock("../state/AppState", () => ({ useApp: () => ({}) }));
const api = vi.mocked(shelfApi);

let store: Record<string, string>;

describe("TemplatesPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    store = { Besprechung: "# Besprechung\n\n- [ ] Punkt\n", Tagebuch: "---\nart: privat\n---\n# Heute\n" };
    api.listTemplates.mockImplementation(async () => Object.keys(store).sort());
    api.readTemplate.mockImplementation(async (n) => store[n]);
    api.saveTemplate.mockImplementation(async (n, md) => {
      store[n] = md;
    });
    api.renameTemplate.mockImplementation(async (o, n) => {
      store[n] = store[o];
      delete store[o];
    });
    api.deleteTemplate.mockImplementation(async (n) => {
      delete store[n];
    });
  });
  afterEach(cleanup);

  const show = async () => {
    render(<TemplatesPage onError={vi.fn()} />);
    await act(async () => {});
  };
  const paper = () => document.querySelector(".template-body") as HTMLElement;

  it("shows a template formatted like a page", async () => {
    await show();
    expect(screen.getByRole("heading", { name: "Besprechung", level: 2 })).toBeInTheDocument();
    expect(paper().querySelector("h1")).toHaveTextContent("Besprechung");
    expect(paper().querySelector('input[type="checkbox"]')).not.toBeNull();
    expect(paper()).toHaveAttribute("contenteditable", "false");
  });

  it("creates a new template", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Neue Vorlage/ }));
    const name = screen.getByLabelText("Name der Vorlage");
    expect(paper()).toHaveAttribute("contenteditable", "true");
    expect(screen.getByRole("toolbar", { name: "Formatierung" })).toBeInTheDocument();
    // a taken name is refused before saving
    fireEvent.change(name, { target: { value: "tagebuch" } });
    expect(screen.getByText("Es gibt schon eine Vorlage „tagebuch“.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Speichern/ })).toBeDisabled();
    fireEvent.change(name, { target: { value: "Wochenbericht" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Speichern/ }));
    });
    expect(api.saveTemplate).toHaveBeenCalledWith("Wochenbericht", "# Titel\n\nText der Vorlage …\n");
    expect(screen.getByRole("heading", { name: "Wochenbericht", level: 2 })).toBeInTheDocument();
  });

  it("edits and renames a template, keeping its front matter", async () => {
    await show();
    fireEvent.click(screen.getByText("Tagebuch"));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    fireEvent.change(screen.getByLabelText("Name der Vorlage"), { target: { value: "Journal" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Speichern/ }));
    });
    expect(api.renameTemplate).toHaveBeenCalledWith("Tagebuch", "Journal");
    expect(api.saveTemplate).toHaveBeenCalledWith("Journal", "---\nart: privat\n---\n# Heute\n");
    expect(screen.getByText("Journal", { selector: ".template-list span" })).toBeInTheDocument();
  });

  it("asks before leaving unsaved changes, and deletes after asking", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: /Bearbeiten/ }));
    fireEvent.change(screen.getByLabelText("Name der Vorlage"), { target: { value: "Anders" } });
    fireEvent.click(screen.getByText("Tagebuch"));
    const ask = screen.getByRole("dialog", { name: "Änderungen verwerfen" });
    fireEvent.click(within(ask).getByText("Abbrechen"));
    expect(screen.getByLabelText("Name der Vorlage")).toHaveValue("Anders");
    fireEvent.click(screen.getByRole("button", { name: /Abbrechen/ }));
    fireEvent.click(screen.getByRole("button", { name: "Vorlage Besprechung löschen" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Vorlage löschen" })).getByText("Löschen"));
    });
    expect(api.deleteTemplate).toHaveBeenCalledWith("Besprechung");
    expect(screen.queryByText("Besprechung", { selector: ".template-list span" })).toBeNull();
  });
});
