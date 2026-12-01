import { useEffect } from "react";
import { runBackgroundExtraction } from "./pdf/backgroundExtract";
import { AppStateProvider, useApp, useShelfChanged } from "./state/AppState";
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
      <AppShell>{view.kind === "shelf" ? <ShelfView /> : <BookView />}</AppShell>
      <SearchPalette />
    </>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <Root />
    </AppStateProvider>
  );
}
