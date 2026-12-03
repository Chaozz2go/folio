import { useEffect } from "react";
import { runBackgroundExtraction } from "./pdf/backgroundExtract";
import { AppStateProvider, Pane, useApp, useShelfChanged } from "./state/AppState";
import FirstStart from "./setup/FirstStart";
import { ShelfView } from "./shelf/ShelfView";
import { BookView } from "./book/BookView";
import { SearchPalette } from "./search/SearchPalette";
import { AppShell, BareFrame } from "./ui/AppShell";

function Root() {
  const { loaded, shelfPath, view } = useApp();

  // Index PDFs that have no searchable text yet, once the shelf is known.
  useEffect(() => {
    if (shelfPath) void runBackgroundExtraction();
  }, [shelfPath]);
  // External renames and moves change page ids, which key the stored text. A batch
  // of Markdown page edits only (every autosave, too) cannot affect any PDF.
  useShelfChanged((ids) => {
    if (shelfPath && !ids.every((id) => id.toLowerCase().endsWith(".md"))) {
      void runBackgroundExtraction();
    }
  });

  if (!loaded) return null;
  if (!shelfPath)
    return (
      <BareFrame>
        <FirstStart />
      </BareFrame>
    );
  return (
    <>
      <AppShell>{view.kind === "shelf" ? <ShelfView /> : <BookPanes />}</AppShell>
      <SearchPalette />
    </>
  );
}

/** The open book, or two side by side; a click into a half brings it to the front (keys go there). */
function BookPanes() {
  const { tabs, selectTab } = useApp();
  if (!tabs || !tabs.active) return <BookView />;
  const pair = tabs.tabs.filter((t) => t.key === tabs.active || t.key === tabs.split);
  return (
    <div className={`book-panes${pair.length > 1 ? " split" : ""}`}>
      {pair.map((t) => {
        const active = t.key === tabs.active;
        return (
          <div
            key={t.key}
            className={`book-pane${active ? " active" : ""}`}
            data-tab={t.key}
            onPointerDownCapture={() => {
              if (!active) selectTab?.(t.key);
            }}
          >
            <Pane tabKey={t.key} active={active}>
              <BookView />
            </Pane>
          </div>
        );
      })}
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <Root />
    </AppStateProvider>
  );
}
