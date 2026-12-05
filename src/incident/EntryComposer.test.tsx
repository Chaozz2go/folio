import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EntryComposer, forgetDrafts } from "./EntryComposer";

const m = vi.hoisted(() => ({ saveFile: vi.fn(), saveImage: vi.fn() }));
vi.mock("../api/shelf", () => ({ saveFile: m.saveFile, saveImage: m.saveImage }));

const KINDS = [
  { id: "beobachtung", label: "Beobachtung" },
  { id: "massnahme", label: "Maßnahme" },
];

afterEach(() => {
  cleanup();
  forgetDrafts();
  vi.clearAllMocks();
});

const show = (submit = vi.fn(async () => {}), draftKey = "incident:A") =>
  render(<EntryComposer bookId="A" draftKey={draftKey} kinds={KINDS} withImportant submit={submit} onError={vi.fn()} />);

describe("EntryComposer drafts", () => {
  it("keeps text, kind, star and files when it goes and comes back", async () => {
    m.saveFile.mockResolvedValue("../dateien/trace.pcap");
    const first = show();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Exchange antwortet nicht" } });
    fireEvent.click(screen.getByRole("radio", { name: "Maßnahme" }));
    fireEvent.click(screen.getByRole("button", { name: "Als wichtig markieren" }));
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    await act(async () => void fireEvent.change(input, { target: { files: [new File(["x"], "trace.pcap")] } }));
    await screen.findByText("trace.pcap");
    first.unmount();

    show();
    expect(screen.getByRole("textbox")).toHaveValue("Exchange antwortet nicht");
    expect(screen.getByRole("radio", { name: "Maßnahme" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Als wichtig markieren" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("trace.pcap")).toBeInTheDocument();
    // Another incident has its own draft.
    cleanup();
    show(undefined, "incident:B");
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("forgets the draft once entered", async () => {
    const submit = vi.fn(async () => {});
    const first = show(submit);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "erledigt" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Eintragen" })));
    expect(submit).toHaveBeenCalled();
    first.unmount();
    show();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("throws a draft away on request", async () => {
    show();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "doch nicht" } });
    fireEvent.click(screen.getByRole("button", { name: "Entwurf verwerfen" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Entwurf verwerfen" })).toBeNull();
    cleanup();
    show();
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(""));
  });
});
