import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "../api/types";
import { FLIP_DISTANCE, FlipBar, useFlip } from "./useFlip";

const next: Page = { id: "B/K/02 b.pdf", title: "02 Bescheid", kind: "pdf" };
const prev: Page = { id: "B/K/00 a.md", title: "Antrag", kind: "markdown" };

function Harness(p: { enabled?: boolean; onFlip(dir: string): void}) {
  const box = useRef<HTMLDivElement>(null);
  const flip = useFlip(box, { enabled: p.enabled ?? true, prev, next, page: "B/K/01 x.md", onFlip: p.onFlip });
  return (
    <div ref={box} data-testid="box">
      <FlipBar state={flip} prev={prev} next={next} />
    </div>
  );
}

function scrolledTo(el: HTMLElement, top: number) {
  // A page just opened ignores the rest of the flick that opened it.
  act(() => void vi.advanceTimersByTime(1000));
  Object.defineProperty(el, "scrollHeight", { value: 1000, configurable: true });
  Object.defineProperty(el, "clientHeight", { value: 400, configurable: true });
  el.scrollTop = top;
}

const wheel = (el: HTMLElement, deltaY: number) => fireEvent.wheel(el, { deltaY });

describe("useFlip", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not flip on a short nudge at the end", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 600);
    wheel(box, FLIP_DISTANCE / 3);
    expect(onFlip).not.toHaveBeenCalled();
    expect(screen.getByText("Weiter: 02 Bescheid")).toBeTruthy();
  });

  it("flips to the next page after scrolling on past the end", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 600);
    for (let i = 0; i < 4; i++) wheel(box, FLIP_DISTANCE / 3);
    expect(onFlip).toHaveBeenCalledTimes(1);
    expect(onFlip).toHaveBeenCalledWith("next");
  });

  it("swallows the rest of the flick, so the new page starts at its top", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 600);
    for (let i = 0; i < 3; i++) wheel(box, FLIP_DISTANCE / 3);
    expect(onFlip).toHaveBeenCalledTimes(1);
    // fireEvent returns false when the event's default (scrolling) was prevented.
    expect(wheel(box, 40)).toBe(false);
    act(() => void vi.advanceTimersByTime(1000));
    scrolledTo(box, 300);
    expect(wheel(box, 40)).toBe(true);
  });

  it("flips back when scrolling on past the top", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 0);
    for (let i = 0; i < 4; i++) wheel(box, -FLIP_DISTANCE / 3);
    expect(onFlip).toHaveBeenCalledWith("prev");
    expect(screen.queryByText(/Weiter:/)).toBeNull();
  });

  it("forgets a nudge after a pause", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 600);
    wheel(box, (FLIP_DISTANCE * 2) / 3);
    act(() => void vi.advanceTimersByTime(1000));
    wheel(box, (FLIP_DISTANCE * 2) / 3);
    expect(onFlip).not.toHaveBeenCalled();
  });

  it("does nothing in the middle of a page", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 300);
    for (let i = 0; i < 6; i++) wheel(box, FLIP_DISTANCE / 2);
    expect(onFlip).not.toHaveBeenCalled();
  });

  it("does nothing while the page is being edited", () => {
    const onFlip = vi.fn();
    render(<Harness enabled={false} onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    scrolledTo(box, 600);
    for (let i = 0; i < 6; i++) wheel(box, FLIP_DISTANCE / 2);
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(onFlip).not.toHaveBeenCalled();
  });

  it("flips at once with Page Down at the end", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    scrolledTo(screen.getByTestId("box"), 600);
    fireEvent.keyDown(window, { key: "PageDown" });
    expect(onFlip).toHaveBeenCalledWith("next");
  });

  it("ignores the rest of the flick right after arriving", () => {
    const onFlip = vi.fn();
    render(<Harness onFlip={onFlip} />);
    const box = screen.getByTestId("box");
    Object.defineProperty(box, "scrollHeight", { value: 400, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 400, configurable: true });
    for (let i = 0; i < 6; i++) wheel(box, FLIP_DISTANCE / 2);
    expect(onFlip).not.toHaveBeenCalled();
  });

  it("lets keys typed into a field alone", () => {
    const onFlip = vi.fn();
    render(
      <>
        <Harness onFlip={onFlip} />
        <input aria-label="Suche" />
      </>,
    );
    scrolledTo(screen.getByTestId("box"), 600);
    fireEvent.keyDown(screen.getByLabelText("Suche"), { key: " " });
    expect(onFlip).not.toHaveBeenCalled();
  });
});
