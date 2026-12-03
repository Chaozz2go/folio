import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TaskDialog } from "./TaskDialog";

describe("Neue Aufgabe", () => {
  afterEach(cleanup);

  it("builds the task from the fields and shows how it will be written", () => {
    const onSubmit = vi.fn();
    render(<TaskDialog me="Chris" people={["Anna Müller", "Chris"]} withTeam onSubmit={onSubmit} onCancel={vi.fn()} />);
    const save = screen.getByRole("button", { name: "Aufgabe anlegen" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Aufgabe"), { target: { value: "Backup-Band wechseln" } });
    // For me unless chosen otherwise.
    expect(screen.getByLabelText("Für")).toHaveValue("Chris");
    fireEvent.change(screen.getByLabelText("Fällig am"), { target: { value: "2026-12-07" } });
    fireEvent.change(screen.getByLabelText("Wiederholen"), { target: { value: "jeden Montag" } });
    expect(screen.getByText("- [ ] Backup-Band wechseln @Chris jeden Montag bis 07.12.2026")).toBeInTheDocument();
    expect(screen.getByText(/Kommt nach dem Abhaken mit dem nächsten Termin wieder/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Team" }));
    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledWith("Backup-Band wechseln @Chris jeden Montag bis 07.12.2026", "team");
  });

  it("names someone else with @ so the line goes when it is ticked off", () => {
    const onSubmit = vi.fn();
    render(<TaskDialog me="Chris" people={["Anna Müller"]} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Aufgabe"), { target: { value: "Switch beschriften" } });
    fireEvent.change(screen.getByLabelText("Für"), { target: { value: "Anna Müller" } });
    expect(screen.queryByRole("radio", { name: "Team" })).toBeNull();
    fireEvent.keyDown(screen.getByLabelText("Aufgabe"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledWith("Switch beschriften @Anna Müller", "privat");
  });
});
