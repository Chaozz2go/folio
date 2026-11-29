import { useEffect } from "react";
import { runBackgroundExtraction } from "./pdf/backgroundExtract";
import { AppStateProvider, useApp } from "./state/AppState";
import FirstStart from "./setup/FirstStart";
import { ShelfView } from "./shelf/ShelfView";
import { BookView } from "./book/BookView";
import { SearchPalette } from "./search/SearchPalette";

function Root() {
  const { loaded, shelfPath, view } = useApp();

  // Index PDFs that have no searchable text yet, once the shelf is known.
  useEffect(() => {
    if (shelfPath) void runBackgroundExtraction();
  }, [shelfPath]);

  if (!loaded) return null;
  if (!shelfPath) return <FirstStart />;
  return (
    <>
      {view.kind === "shelf" ? <ShelfView /> : <BookView />}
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
