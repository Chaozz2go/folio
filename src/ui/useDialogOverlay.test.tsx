import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { useDialogOverlay } from "./useDialogOverlay";

function Dialog({ onClose }: { onClose(): void }) {
  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay} data-testid="backdrop">
      <div className="dialog" role="dialog" aria-label="Frage">
        <input aria-label="Name" autoFocus />
        <button type="button">Mitte</button>
        <button type="button" onClick={onClose}>
          Abbrechen
        </button>
      </div>
    </div>
  );
}

function Page({ onClose = () => {} }: { onClose?(): void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        öffnen
      </button>
      {open && (
        <Dialog
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

const flush = () => act(async () => {});

describe("dialog overlay", () => {
  afterEach(cleanup);

  it("is modal for screen readers and closes on a click beside it while nothing was typed", () => {
    const onClose = vi.fn();
    render(<Dialog onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    fireEvent.click(screen.getByRole("button", { name: "Mitte" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByTestId("backdrop"));
    fireEvent.click(screen.getByTestId("backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps what was typed: a click beside it does not close it, Abbrechen does", () => {
    const onClose = vi.fn();
    render(<Dialog onClose={onClose} />);
    fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Wichtig" } });
    fireEvent.mouseDown(screen.getByTestId("backdrop"));
    fireEvent.click(screen.getByTestId("backdrop"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when the press started inside (selecting text, letting go beside it)", () => {
    const onClose = vi.fn();
    render(<Dialog onClose={onClose} />);
    fireEvent.mouseDown(screen.getByLabelText("Name"));
    fireEvent.click(screen.getByTestId("backdrop"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps Tab and Shift+Tab inside the dialog", () => {
    render(<Dialog onClose={() => {}} />);
    const name = screen.getByLabelText("Name");
    const cancel = screen.getByRole("button", { name: "Abbrechen" });
    cancel.focus();
    fireEvent.keyDown(cancel, { key: "Tab" });
    expect(document.activeElement).toBe(name);
    fireEvent.keyDown(name, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });

  it("gives the focus back to where it was when it closes", async () => {
    render(<Page />);
    const opener = screen.getByRole("button", { name: "öffnen" });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await flush();
    expect(document.activeElement).toBe(opener);
  });
});
