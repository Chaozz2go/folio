import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import * as shelfApi from "../api/shelf";
import { HEARTBEAT_MS, IDLE_MS, OTHERS_MS, lockMessage, useIdle, useOtherLocks, usePageLock } from "./usePageLock";

vi.mock("../api/shelf", () => ({
  lockPage: vi.fn(),
  breakLock: vi.fn(),
  refreshLock: vi.fn(),
  unlockPage: vi.fn(),
  pageLocks: vi.fn(),
}));
const api = vi.mocked(shelfApi);
const anna = { pageId: "B/01 K/01 S.md", user: "Anna", session: "a", since: new Date(2026, 11, 1, 14, 2).getTime(), beat: 0 };

describe("page locks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    api.unlockPage.mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it("takes the lock for editing, renews it and gives it back", async () => {
    api.lockPage.mockResolvedValue(null);
    api.refreshLock.mockResolvedValue(true);
    const { result, rerender, unmount } = renderHook(({ id, on }) => usePageLock(id, on), {
      initialProps: { id: "B/01 K/01 S.md" as string | null, on: false },
    });
    expect(result.current.state.kind).toBe("none");
    expect(api.lockPage).not.toHaveBeenCalled();
    rerender({ id: "B/01 K/01 S.md", on: true });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state.kind).toBe("mine");
    await act(() => vi.advanceTimersByTimeAsync(HEARTBEAT_MS));
    expect(api.refreshLock).toHaveBeenCalledWith("B/01 K/01 S.md");
    // another page: the first lock goes back
    rerender({ id: "B/01 K/02 T.md", on: true });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.unlockPage).toHaveBeenCalledWith("B/01 K/01 S.md");
    unmount();
    expect(api.unlockPage).toHaveBeenCalledWith("B/01 K/02 T.md");
  });

  it("tells who edits the page instead", async () => {
    api.lockPage.mockResolvedValue(anna);
    const { result } = renderHook(() => usePageLock("B/01 K/01 S.md", true));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toEqual({ kind: "taken", by: anna });
    expect(lockMessage(anna)).toBe("Anna bearbeitet diese Seite seit 14:02 Uhr.");
    api.lockPage.mockResolvedValue(null);
    act(() => result.current.retry());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state.kind).toBe("mine");
  });

  it("notices a lost lock", async () => {
    api.lockPage.mockResolvedValue(null);
    api.refreshLock.mockResolvedValue(false);
    const { result } = renderHook(() => usePageLock("B/01 K/01 S.md", true));
    await act(() => vi.advanceTimersByTimeAsync(HEARTBEAT_MS));
    expect(result.current.state.kind).toBe("lost");
  });

  it("looks up the locks of others regularly", async () => {
    api.pageLocks.mockResolvedValue([anna]);
    const { result, rerender } = renderHook(({ on }) => useOtherLocks(on), { initialProps: { on: true } });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.get(anna.pageId)?.user).toBe("Anna");
    api.pageLocks.mockResolvedValue([]);
    await act(() => vi.advanceTimersByTimeAsync(OTHERS_MS));
    expect(result.current.size).toBe(0);
    rerender({ on: false });
    expect(result.current.size).toBe(0);
  });

  it("takes a left page over after asking", async () => {
    api.lockPage.mockResolvedValue(anna);
    api.breakLock.mockResolvedValue(null);
    const { result } = renderHook(() => usePageLock("B/01 K/01 S.md", true));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state.kind).toBe("taken");
    act(() => result.current.takeOver());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.breakLock).toHaveBeenCalledWith("B/01 K/01 S.md");
    expect(result.current.state.kind).toBe("mine");
  });

  it("ends editing after a quarter of an hour without input", async () => {
    const onIdle = vi.fn();
    renderHook(() => useIdle(true, IDLE_MS, onIdle));
    await act(() => vi.advanceTimersByTimeAsync(IDLE_MS - 1000));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    await act(() => vi.advanceTimersByTimeAsync(IDLE_MS - 1000));
    expect(onIdle).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
