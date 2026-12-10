import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TemplatePicker } from "./TemplatePicker";

vi.mock("../api/shelf", () => ({
  readTemplate: vi.fn(async () => "# {{Titel}}\n\nServer {{Server}} am {{Datum}}\n\n`ping {{Server}}` für {{Ticket}}\n"),
}));

afterEach(cleanup);

describe("TemplatePicker", () => {
  it("asks for the placeholders and fills them in", async () => {
    const onCreate = vi.fn();
    render(<TemplatePicker templates={["Wartung"]} onCreate={onCreate} onDelete={vi.fn()} onClose={vi.fn()} />);
    const server = await screen.findByRole("textbox", { name: "Server" });
    expect(screen.getByRole("textbox", { name: "Ticket" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Datum" })).toBeNull();
    fireEvent.change(server, { target: { value: "srv-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Seite anlegen" }));
    const [title, content] = onCreate.mock.calls[0];
    expect(title).toBe("Wartung");
    expect(content).toMatch(/^# Wartung\n\nServer srv-01 am \d{2}\.\d{2}\.\d{4}\n\n`ping srv-01` für \{\{Ticket\}\}\n$/);
  });
});
