import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { LastEdit, announceSaved } from "./LastEdit";

vi.mock("../api/shelf", () => ({ lastEdit: vi.fn() }));
vi.mock("../state/AppState", () => ({ useShelfChanged: () => {} }));
const api = vi.mocked(shelfApi);
const PAGE = "B/01 K/01 Seite.md";

describe("LastEdit", () => {
  afterEach(cleanup);

  it("names who changed the page last and updates after a save", async () => {
    api.lastEdit.mockResolvedValue({ name: "Anna", time: Date.now() });
    const onClick = vi.fn();
    render(<LastEdit pageId={PAGE} onClick={onClick} />);
    expect(await screen.findByRole("button", { name: /Zuletzt geändert von Anna · Heute/ })).toBeInTheDocument();
    api.lastEdit.mockResolvedValue({ name: "Ben", time: Date.now() });
    await act(async () => announceSaved(PAGE));
    fireEvent.click(await screen.findByRole("button", { name: /von Ben/ }));
    expect(onClick).toHaveBeenCalled();
  });

  it("shows nothing for pages not changed in Folio yet", async () => {
    api.lastEdit.mockResolvedValue(null);
    const { container } = render(<LastEdit pageId={PAGE} />);
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});
