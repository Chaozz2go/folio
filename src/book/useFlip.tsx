import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Page } from "../api/types";

/** How far one has to scroll on past the end (px of wheel travel) to turn the page. */
export const FLIP_DISTANCE = 240;
/** A pause this long forgets a nudge. */
const FORGET_MS = 600;
/** Wheel events closer together than this belong to one gesture (a flick and its momentum). */
const GESTURE_GAP_MS = 200;

export type FlipDir = "next" | "prev";
export interface FlipState {
  dir: FlipDir | null;
  /** 0 … 1: how far along the turn is. */
  progress: number;
  /** Middle of the page (px from the box's left edge), to place the bar under the page, not the side panel. */
  center?: number;
}

interface Options {
  enabled: boolean;
  /** Whether keys turn pages here (two books side by side: only the half in front). Default true. */
  keys?: boolean;
  prev: Page | null;
  next: Page | null;
  /** The page shown: a new page starts fresh. */
  page: string | null;
  onFlip(dir: FlipDir): void;
}

/** The element that scrolls the page: the paper desk, a file view, or the box itself. */
const scrollerIn = (box: HTMLElement) => box.querySelector<HTMLElement>(".paper-bg, .file-view") ?? box;
const atEnd = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
const atTop = (el: HTMLElement) => el.scrollTop <= 1;
/** A dialog is open: nothing behind it turns. */
const dialogOpen = () => !!document.querySelector(".dialog-overlay, [role=dialog]");

/** Something between `target` and `scroller` (a long code block, a wide table) still scrolls that way itself. */
function innerScrolls(target: EventTarget | null, scroller: HTMLElement, down: boolean): boolean {
  for (let el = target instanceof HTMLElement ? target : null; el && el !== scroller; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    if (down ? !atEnd(el) : !atTop(el)) return true;
  }
  return false;
}

function typingIn(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return (
    !!el &&
    (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "AUDIO", "VIDEO"].includes(el.tagName))
  );
}

/**
 * Turning pages by scrolling on: at the end of a page, scrolling further fills a bar and then opens the next
 * page; at the top, the previous one. Page Down / Space at the end and Page Up at the top turn at once.
 *
 * Only a gesture that starts at the edge counts: a flick from the middle that runs into the end stops there,
 * and the momentum of the flick that turned the page is swallowed, however long it lasts.
 */
export function useFlip(box: RefObject<HTMLElement | null>, o: Options): FlipState {
  const [state, setState] = useState<FlipState>({ dir: null, progress: 0 });
  const opts = useRef(o);
  opts.current = o;
  const travel = useRef({
    dir: null as FlipDir | null,
    px: 0,
    /** Time of the last wheel event. */
    lastWheel: 0,
    /** Whether the current gesture may turn the page (null: not decided yet). */
    counts: null as boolean | null,
    /** The current gesture turned the page: the rest of it is swallowed. */
    swallowing: false,
  });
  const forget = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // A gesture going on while the page changes (the one that turned it) does not count on the new page.
    Object.assign(travel.current, { dir: null, px: 0, lastWheel: Date.now(), counts: false });
    setState({ dir: null, progress: 0 });
  }, [o.page]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const t = travel.current;
    const reset = () => {
      t.dir = null;
      t.px = 0;
      setState({ dir: null, progress: 0 });
    };
    const turn = (dir: FlipDir) => {
      reset();
      t.swallowing = true;
      opts.current.onFlip(dir);
    };
    const onWheel = (e: WheelEvent) => {
      // Ctrl + wheel (and a touchpad pinch) zooms.
      if (e.ctrlKey || e.metaKey || e.deltaY === 0) return;
      const now = Date.now();
      const newGesture = now - t.lastWheel > GESTURE_GAP_MS;
      t.lastWheel = now;
      if (newGesture) {
        t.swallowing = false;
        t.counts = null;
      }
      if (t.swallowing) {
        e.preventDefault();
        return;
      }
      const { enabled, prev, next } = opts.current;
      if (!enabled || dialogOpen()) return;
      const scroller = scrollerIn(el);
      const dir: FlipDir = e.deltaY > 0 ? "next" : "prev";
      // Only the page itself: not the side panel, not a menu, not a code block that still scrolls.
      if (!(e.target instanceof Node) || !scroller.contains(e.target)) return;
      if (innerScrolls(e.target, scroller, dir === "next")) return;
      const edge = dir === "next" ? atEnd(scroller) : atTop(scroller);
      if (t.counts === null) t.counts = edge;
      if (!t.counts || !edge || !(dir === "next" ? next : prev)) {
        if (t.px) reset();
        return;
      }
      if (t.dir !== dir) {
        t.dir = dir;
        t.px = 0;
      }
      // Lines (Firefox, some mice) count as 16 px.
      t.px += Math.abs(e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
      if (forget.current) clearTimeout(forget.current);
      if (t.px >= FLIP_DISTANCE) {
        turn(dir);
        return;
      }
      const a = scroller.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const center = a.width > 0 ? a.left - b.left + a.width / 2 : undefined;
      setState({ dir, progress: t.px / FLIP_DISTANCE, center });
      forget.current = setTimeout(reset, FORGET_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      const { enabled, prev, next, keys = true } = opts.current;
      if (!keys) return;
      // A held key does not run through the book.
      if (!enabled || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (typingIn(e.target) || dialogOpen()) return;
      // Keys typed somewhere else (a dialog, the side panel's comment box) are theirs.
      const target = e.target instanceof Node ? e.target : null;
      if (target && target !== document.body && target !== document.documentElement && !el.contains(target)) return;
      const scroller = scrollerIn(el);
      if ((e.key === "PageDown" || (e.key === " " && !e.shiftKey)) && next && atEnd(scroller)) {
        e.preventDefault();
        turn("next");
      } else if ((e.key === "PageUp" || (e.key === " " && e.shiftKey)) && prev && atTop(scroller)) {
        e.preventDefault();
        turn("prev");
      }
    };
    // Not passive: the momentum after turning must not scroll the new page.
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      if (forget.current) clearTimeout(forget.current);
    };
  }, [box]);

  return state;
}

/** The bar at the bottom (or top) that fills while scrolling on toward the next (or previous) page. */
export function FlipBar({ state, prev, next }: { state: FlipState; prev: Page | null; next: Page | null }) {
  const target = state.dir === "next" ? next : state.dir === "prev" ? prev : null;
  if (!target || state.progress <= 0) return null;
  const Icon = state.dir === "next" ? ChevronDown : ChevronUp;
  return (
    <div
      className={`flip-bar flip-${state.dir}`}
      role="status"
      style={state.center !== undefined ? { left: state.center } : undefined}
    >
      <span className="flip-fill" style={{ width: `${Math.round(state.progress * 100)}%` }} />
      <span className="flip-text">
        <Icon size={14} />
        {state.dir === "next" ? "Weiter" : "Zurück"}: {target.title}
      </span>
    </div>
  );
}
