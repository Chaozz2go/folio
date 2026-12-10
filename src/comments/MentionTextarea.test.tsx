import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MentionTextarea } from "./MentionTextarea";

afterEach(cleanup);

function Box({ onKeyDown }: { onKeyDown?: (e: React.KeyboardEvent) => void }) {
  const [v, setV] = useState("");
  return (
    <MentionTextarea aria-label="Text" value={v} onChange={setV} people={["Anna Berg", "Chris Müller", "Max"]} onKeyDown={onKeyDown} />
  );
}

const type = (box: HTMLTextAreaElement, value: string) => {
  fireEvent.change(box, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
};

describe("MentionTextarea", () => {
  it("offers the names after @ and puts the chosen one in", () => {
    render(<Box />);
    const box = screen.getByLabelText("Text") as HTMLTextAreaElement;
    type(box, "Frage an @ch");
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Chris Müller"]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("Frage an @Chris Müller ");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("picks with the arrow keys and by clicking", () => {
    render(<Box />);
    const box = screen.getByLabelText("Text") as HTMLTextAreaElement;
    type(box, "@");
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.value).toBe("@Chris Müller ");
    type(box, "@Chris Müller und @m");
    fireEvent.mouseDown(screen.getByRole("option", { name: "Max" }));
    expect(box.value).toBe("@Chris Müller und @Max ");
  });

  it("leaves mail addresses alone, and Escape only closes the list", () => {
    const onKeyDown = vi.fn();
    render(<Box onKeyDown={onKeyDown} />);
    const box = screen.getByLabelText("Text") as HTMLTextAreaElement;
    type(box, "admin@ch");
    expect(screen.queryByRole("listbox")).toBeNull();
    type(box, "hallo @a");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onKeyDown).not.toHaveBeenCalled();
    // Without the list, keys go on as before (Ctrl+Enter sends).
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
