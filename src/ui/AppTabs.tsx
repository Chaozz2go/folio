import { useEffect, useRef, useState } from "react";
import { BookOpen, Columns2, X } from "lucide-react";
import { useApp } from "../state/AppState";
import type { Tab } from "../state/tabs";
import "./tabs.css";

/**
 * The open tabs, like in a browser: a click brings one to the front, the middle button or × closes it,
 * the split icon (or right-click) shows it beside the one in front. Shown as soon as a tab is open, also over the shelf.
 */
export function AppTabs() {
  const { tabs, view, selectTab, closeTab, splitWith, requestLeave } = useApp();
  const [menu, setMenu] = useState<{ tab: Tab; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  // A menu for a tab that closed meanwhile goes too.
  const menuTabGone = !!menu && !tabs?.tabs.some((t) => t.key === menu.tab.key);
  useEffect(() => {
    if (menuTabGone) setMenu(null);
  }, [menuTabGone]);
  if (!tabs || tabs.tabs.length === 0) return null;
  const onShelf = view.kind === "shelf";
  const shown = (t: Tab) => !onShelf && (t.key === tabs.active || t.key === tabs.split);
  // Saving the open pages first: the tab in front may be replaced.
  const select = (key: string) => (key === tabs.active && !onShelf ? undefined : requestLeave(() => selectTab?.(key)));
  const close = (key: string) => {
    const tab = tabs.tabs.find((t) => t.key === key);
    if (!tab) return;
    if (shown(tab)) requestLeave(() => closeTab?.(key));
    else closeTab?.(key);
  };
  return (
    <div className="app-tabs" role="tablist" aria-label="Offene Bücher">
      {tabs.tabs.map((t) => {
        const name = t.title || "…";
        return (
          <div
            key={t.key}
            className={`app-tab${shown(t) ? " shown" : ""}${t.key === tabs.active && !onShelf ? " active" : ""}`}
            title={t.book && t.book !== t.title ? `${t.book} › ${t.title}` : name}
            onMouseDown={(e) => {
              // The middle button closes the tab; it does not start scrolling.
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                close(t.key);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ tab: t, x: e.clientX, y: e.clientY });
            }}
          >
            <button type="button" role="tab" aria-selected={shown(t)} className="app-tab-name" onClick={() => select(t.key)}>
              <span className="app-tab-dot" style={t.color ? { background: t.color } : undefined}>
                {!t.color && <BookOpen size={11} />}
              </span>
              <span className="app-tab-title">{name}</span>
            </button>
            {!shown(t) && t.key !== tabs.active && (
              <button
                type="button"
                className="app-tab-beside"
                aria-label={`„${name}“ nebeneinander anzeigen`}
                title="Nebeneinander anzeigen"
                onClick={() => requestLeave(() => splitWith?.(t.key))}
              >
                <Columns2 size={13} />
              </button>
            )}
            <button type="button" className="app-tab-close" aria-label={`Tab „${name}“ schließen`} onClick={() => close(t.key)}>
              <X size={13} />
            </button>
          </div>
        );
      })}
      {tabs.split && (
        <button type="button" className="app-tab-unsplit" onClick={() => requestLeave(() => splitWith?.(null))}>
          <Columns2 size={14} />
          Nebeneinander beenden
        </button>
      )}
      {menu && !menuTabGone && (
        <div ref={menuRef} className="app-tab-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          {menu.tab.key !== tabs.active && menu.tab.key !== tabs.split && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const key = menu.tab.key;
                setMenu(null);
                requestLeave(() => splitWith?.(key));
              }}
            >
              <Columns2 size={14} />
              Nebeneinander anzeigen
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const key = menu.tab.key;
              setMenu(null);
              close(key);
            }}
          >
            <X size={14} />
            Tab schließen
          </button>
        </div>
      )}
    </div>
  );
}
