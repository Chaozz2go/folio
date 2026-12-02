import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Page } from "../api/types";

/** How far one has to scroll on past the end (px of wheel travel) to turn the page. */
export const FLIP_DISTANCE = 240;
/** A pause this long forgets a nudge. */
const FORGET_MS = 600;
/** After turning, the rest of a flick does not turn again. */
const SETTLE_MS = 700;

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

function typingIn(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(el.tagName));
}

/**
 * Turning pages by scrolling on: at the end of a page, scrolling further fills a bar and then opens the next
 * page; at the top, the previous one. Page Down / Space at the end and Page Up at the top turn at once.
 */
export function useFlip(box: RefObject<HTMLElement | null>, o: Options): FlipState {
  const [state, setState] = useState<FlipState>({ dir: null, progress: 0 });
  const opts = useRef(o);
  opts.current = o;
  const travel = useRef({ dir: null as FlipDir | null, px: 0, settleUntil: 0, swallowUntil: 0 });
  const forget = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    travel.current = { ...travel.current, dir: null, px: 0, settleUntil: Date.now() + SETTLE_MS };
    setState({ dir: null, progress: 0 });
  }, [o.page]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const reset = () => {
      travel.current.dir = null;
      travel.current.px = 0;
      setState({ dir: null, progress: 0 });
    };
    const turn = (dir: FlipDir) => {
      reset();
      travel.current.settleUntil = Date.now() + SETTLE_MS;
      // The rest of the flick must not scroll the new page away from its start.
      travel.current.swallowUntil = Date.now() + SETTLE_MS;
      opts.current.onFlip(dir);
    };
    const onWheel = (e: WheelEvent) => {
      const { enabled, prev, next } = opts.current;
      if (Date.now() < travel.current.swallowUntil) {
        e.preventDefault();
        return;
      }
      if (!enabled || e.deltaY === 0) return;
      if (Date.now() < travel.current.settleUntil) return;
      const scroller = scrollerIn(el);
      const dir: FlipDir = e.deltaY > 0 ? "next" : "prev";
      const edge = dir === "next" ? atEnd(scroller) : atTop(scroller);
      if (!edge || !(dir === "next" ? next : prev)) {
        if (travel.current.px) reset();
        return;
      }
      if (travel.current.dir !== dir) {
        travel.current.dir = dir;
        travel.current.px = 0;
      }
      // Lines (Firefox, some mice) count as 16 px.
      travel.current.px += Math.abs(e.deltaY) * (e.deltaMode === 1 ? 16 : 1);
      if (forget.current) clearTimeout(forget.current);
      if (travel.current.px >= FLIP_DISTANCE) {
        turn(dir);
        return;
      }
      const a = scroller.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const center = a.width > 0 ? a.left - b.left + a.width / 2 : undefined;
      setState({ dir, progress: travel.current.px / FLIP_DISTANCE, center });
      forget.current = setTimeout(reset, FORGET_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      const { enabled, prev, next } = opts.current;
      if (!enabled || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typingIn(e.target)) return;
      const scroller = scrollerIn(el);
      if ((e.key === "PageDown" || (e.key === " " && !e.shiftKey)) && next && atEnd(scroller)) {
        e.preventDefault();
        turn("next");
      } else if ((e.key === "PageUp" || (e.key === " " && e.shiftKey)) && prev && atTop(scroller)) {
        e.preventDefault();
        turn("prev");
      }
    };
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
