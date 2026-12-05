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

describe("EntryComposer event time ahead", () => {
  it("takes a time a few minutes ahead (another clock) as now, not as yesterday", async () => {
    const { eventTime } = await import("./EntryComposer");
    const now = new Date(2026, 11, 5, 9, 25);
    expect(eventTime("09:27", now).getDate()).toBe(5);
    expect(eventTime("09:40", now).getDate()).toBe(4);
  });
});

describe("EntryComposer drafts", () => {
  it("keeps text, kind, star and files when it goes and comes back", async () => {
    m.saveFile.mockResolvedValue("../dateien/trace.pcap");
    const first = show();
    fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "Exchange antwortet nicht" } });
    fireEvent.click(screen.getByRole("radio", { name: "Maßnahme" }));
    fireEvent.click(screen.getByRole("button", { name: "Als wichtig markieren" }));
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    await act(async () => void fireEvent.change(input, { target: { files: [new File(["x"], "trace.pcap")] } }));
    await screen.findByText("trace.pcap");
    first.unmount();

    show();
    expect(screen.getByRole("textbox", { name: /Zeitlinie/ })).toHaveValue("Exchange antwortet nicht");
    expect(screen.getByRole("radio", { name: "Maßnahme" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Als wichtig markieren" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("trace.pcap")).toBeInTheDocument();
    // Another incident has its own draft.
    cleanup();
    show(undefined, "incident:B");
    expect(screen.getByRole("textbox", { name: /Zeitlinie/ })).toHaveValue("");
  });

  it("forgets the draft once entered", async () => {
    const submit = vi.fn(async () => {});
    const first = show(submit);
    fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "erledigt" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Eintragen" })));
    expect(submit).toHaveBeenCalled();
    first.unmount();
    show();
    expect(screen.getByRole("textbox", { name: /Zeitlinie/ })).toHaveValue("");
  });

  it("throws a draft away on request", async () => {
    show();
    fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "doch nicht" } });
    fireEvent.click(screen.getByRole("button", { name: "Entwurf verwerfen" }));
    expect(screen.getByRole("textbox", { name: /Zeitlinie/ })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Entwurf verwerfen" })).toBeNull();
    cleanup();
    show();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Zeitlinie/ })).toHaveValue(""));
  });
});

describe("EntryComposer event time", () => {
  it("enters with the time it happened, and says when it was written", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 5, 9, 25));
    try {
      const submit = vi.fn(async () => {});
      show(submit);
      fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "Exchange fällt aus" } });
      fireEvent.change(screen.getByLabelText("Uhrzeit des Ereignisses"), { target: { value: "09:12" } });
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Eintragen" })));
      const [text, , , at] = submit.mock.calls[0] as unknown as [string, string, boolean, Date];
      expect(text).toBe("Exchange fällt aus _(nachgetragen 09:25)_");
      expect([at.getHours(), at.getMinutes(), at.getDate()]).toEqual([9, 12, 5]);
      // Back to "now" for the next entry.
      expect(screen.getByLabelText("Uhrzeit des Ereignisses")).toHaveValue("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a time later than now as yesterday's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 5, 0, 10));
    try {
      const submit = vi.fn(async () => {});
      show(submit);
      fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "Backup lief nicht" } });
      fireEvent.change(screen.getByLabelText("Uhrzeit des Ereignisses"), { target: { value: "23:50" } });
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Eintragen" })));
      const at = (submit.mock.calls[0] as unknown as [string, string, boolean, Date])[3];
      expect([at.getDate(), at.getHours()]).toEqual([4, 23]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("enters without a note when no time is set", async () => {
    const submit = vi.fn(async () => {});
    show(submit);
    fireEvent.change(screen.getByRole("textbox", { name: /Zeitlinie/ }), { target: { value: "jetzt" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Eintragen" })));
    expect((submit.mock.calls[0] as unknown as [string])[0]).toBe("jetzt");
  });
});
