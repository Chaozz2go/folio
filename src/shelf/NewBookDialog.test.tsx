import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NewBookDialog } from "./NewBookDialog";

describe("NewBookDialog", () => {
  afterEach(cleanup);

  it("picks the Regal from chips, Allgemein first and chosen by default", () => {
    const onSubmit = vi.fn();
    render(
      <NewBookDialog
        heading="Neues Buch"
        submitLabel="Anlegen"
        offerKinds
        regale={["2026", "Allgemein", "IT"]}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Regal" });
    const chips = within(group).getAllByRole("radio");
    expect(chips.map((c) => c.textContent)).toEqual(["Allgemein", "2026", "IT"]);
    expect(chips[0]).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("combobox", { name: "Zielregal" })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Titel"), { target: { value: "Netz" } });
    fireEvent.click(chips[1]);
    expect(chips[1]).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(onSubmit).toHaveBeenCalledWith("Netz", "book", null, "2026");
  });

  it("starts in the Regal it was opened from, and Allgemein means the standard one", () => {
    const onSubmit = vi.fn();
    render(
      <NewBookDialog
        heading="Neues Buch"
        submitLabel="Anlegen"
        offerKinds
        regale={["2026"]}
        initialRegal="2026"
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole("radio", { name: "2026" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Allgemein" }));
    fireEvent.change(screen.getByPlaceholderText("Titel"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(onSubmit).toHaveBeenCalledWith("X", "book", null, null);
  });

  it("offers a Hefte book for magazines", () => {
    const onSubmit = vi.fn();
    render(<NewBookDialog heading="Neues Buch" submitLabel="Anlegen" offerKinds regale={[]} onSubmit={onSubmit} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("radio", { name: /Hefte/ }));
    expect(screen.getByPlaceholderText("Titel")).toHaveValue("Hefte");
    expect(screen.getByRole("radio", { name: /Hefte/ })).toHaveTextContent(/nicht in den Sicherungen/);
    fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
    expect(onSubmit).toHaveBeenCalledWith("Hefte", "hefte", null, null);
  });
});
