import { AppStateProvider, useApp } from "./state/AppState";
import FirstStart from "./setup/FirstStart";
import { ShelfView } from "./shelf/ShelfView";
import { BookView } from "./book/BookView";

function Root() {
  const { loaded, shelfPath, view } = useApp();
  if (!loaded) return null;
  if (!shelfPath) return <FirstStart />;
  return view.kind === "shelf" ? <ShelfView /> : <BookView />;
}

export default function App() {
  return (
    <AppStateProvider>
      <Root />
    </AppStateProvider>
  );
}
