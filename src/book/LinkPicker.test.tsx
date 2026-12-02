import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LinkPicker } from "./LinkPicker";
import * as shelfApi from "../api/shelf";
import type { LinkTarget } from "../api/types";

vi.mock("../api/shelf", () => ({ linkTargets: vi.fn() }));
const api = vi.mocked(shelfApi);

const targets: LinkTarget[] = [
  { kind: "book", id: "Linux", label: "Linux", href: "../../Linux/" },
  { kind: "chapter", id: "Linux/01 Basis", label: "Linux › Basis", href: "../../Linux/01%20Basis/" },
  {
    kind: "page",
    id: "Linux/01 Basis/01 Shell.md",
    label: "Linux › Basis › Shell",
    href: "../../Linux/01%20Basis/01%20Shell.md",
  },
];

describe("LinkPicker", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.linkTargets.mockResolvedValue(targets);
  });
  afterEach(cleanup);

  it("filters by every word of the query and picks with Enter", async () => {
    const onPick = vi.fn();
    render(<LinkPicker fromPageId="2025/Max/01 K/01 S.md" onPick={onPick} onClose={vi.fn()} />);
    expect(await screen.findByText("Linux › Basis › Shell")).toBeInTheDocument();
    expect(api.linkTargets).toHaveBeenCalledWith("2025/Max/01 K/01 S.md");
    const input = screen.getByLabelText("Verweis-Ziel suchen");
    fireEvent.change(input, { target: { value: "shell linux" } });
    expect(screen.queryByText("Linux › Basis")).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(targets[2]);
  });

  it("moves the selection with the arrow keys and closes on Escape", async () => {
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(<LinkPicker fromPageId="B/01 K/01 S.md" onPick={onPick} onClose={onClose} />);
    await screen.findByText("Linux › Basis");
    const input = screen.getByLabelText("Verweis-Ziel suchen");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith(targets[1]);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
