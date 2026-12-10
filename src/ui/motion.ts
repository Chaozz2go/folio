/**
 * "auto" when Windows is set to show fewer animations (Einstellungen → Barrierefreiheit →
 * Animationseffekte), else "smooth": for scrolling started from code, which CSS cannot slow down.
 */
export function scrollBehavior(): ScrollBehavior {
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return reduce ? "auto" : "smooth";
}
