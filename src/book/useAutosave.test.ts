import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAutosave } from "./useAutosave";

describe("useAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves the last content once after 1000 ms idle", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("a"));
    await act(() => vi.advanceTimersByTimeAsync(500));
    act(() => result.current.schedule("ab"));
    expect(result.current.dirty).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("ab");
    expect(result.current.dirty).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush saves immediately", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("x"));
    await act(() => result.current.flush());
    expect(save).toHaveBeenCalledWith("x");
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("does not write on unmount while paused (an open conflict decides first)", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("mine"));
    act(() => result.current.setPaused(true));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(save).not.toHaveBeenCalled();
  });

  it("still writes pending edits on unmount when not paused", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("mine"));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledWith("mine");
  });

  it("flush with nothing pending does not save", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave(save));
    await act(() => result.current.flush());
    expect(save).not.toHaveBeenCalled();
  });

  it("a save failing after discard() does not bring the discarded content back", async () => {
    let reject!: (e: Error) => void;
    const save = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((_, rej) => (reject = rej)))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("alt"));
    let flushing!: Promise<void>;
    act(() => {
      flushing = result.current.flush();
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(save).toHaveBeenCalledWith("alt");
    act(() => result.current.discard());
    await act(async () => {
      reject(new Error("weg"));
      await flushing.catch(() => {});
    });
    expect(result.current.hasPending()).toBe(false);
    expect(result.current.dirty).toBe(false);
    await act(() => result.current.flush());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps failed content pending so the next flush retries", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("voll")).mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("x"));
    await act(async () => {
      await expect(result.current.flush()).rejects.toThrow("voll");
    });
    expect(result.current.dirty).toBe(true);
    await act(() => result.current.flush());
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("x");
    expect(result.current.dirty).toBe(false);
  });
});
