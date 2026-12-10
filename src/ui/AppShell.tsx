import { requestComment } from "../comments/openComment";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { bookOfPage } from "../shelf/ids";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  BookOpen,
  ChevronDown,
  CircleHelp,
  House,
  UsersRound,
  ChevronRight,
  FolderOpen,
  Leaf,
  TriangleAlert,
  Copy,
  Database,
  Layers,
  Minus,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Square,
  ListChecks,
  User,
  Users,
  WifiOff,
  SquarePen,
  Star,
  Sun,
  X,
  Trash2,
  NotebookPen,
  Newspaper,
} from "lucide-react";
import { createGuideBook, finishSetup, myMentions, myTasks, quickNote, reviewPages, scanShelf } from "../api/shelf";
import { REVIEWS_CHANGED, reviewState, toCheck } from "../review/review";
import type { BookSummary, MyMention } from "../api/types";
import { TASKS_CHANGED, groupOf } from "../shelf/TasksPage";
import { noteTime, noteTitle } from "./recent";
import { useApp, useShelfChanged, type ShelfSection } from "../state/AppState";
import { AppTabs } from "./AppTabs";
import { MENTIONS_SEEN, markSeen, takeNew, unseen } from "./mentions";
import { Bell } from "./Bell";
import { ErrorBoundary } from "./ErrorBoundary";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { newerRelease, type Update } from "./updateCheck";
import { listen } from "@tauri-apps/api/event";
import { register as registerShortcut, unregister as unregisterShortcut } from "@tauri-apps/plugin-global-shortcut";
import { SetupWizard } from "../setup/SetupWizard";
import { LIBRARY_CHANGED, libraryChanged } from "./libraryChanged";
import { requestEditAtEnd } from "../book/editRequest";
import { forget } from "../book/pageCache";
import { ThemeIconButton } from "./theme";
import { globalNoteOn, navHidden, onNavChange, onUpdateCheckChange, readFlag, updateCheckOn, writeFlag } from "./prefs";
import { UndoProvider } from "./Undo";
import { Reminders } from "./Reminders";
import { backupProblem, useBackupInfo } from "./backupWatch";
import "./shell.css";
import "./dialog.css";
import "./dialogs.css";
import "../search/search.css";
import { useDialogOverlay } from "./useDialogOverlay";

const NAV: { section: ShelfSection; label: string; Icon: typeof BookOpen }[] = [
  { section: "home", label: "Startseite", Icon: House },
  { section: "shelf", label: "Bücherregal", Icon: BookOpen },
  { section: "tasks", label: "Meine Aufgaben", Icon: ListChecks },
  { section: "incidents", label: "Incidents", Icon: TriangleAlert },
  { section: "akten", label: "Akten", Icon: FolderOpen },
  { section: "logbuch", label: "Logbuch", Icon: NotebookPen },
  { section: "hefte", label: "Hefte", Icon: Newspaper },
];
const NAV_ADMIN: typeof NAV = [
  { section: "templates", label: "Vorlagen", Icon: Layers },
  { section: "papierkorb", label: "Papierkorb", Icon: Trash2 },
  { section: "settings", label: "Einstellungen", Icon: Settings },
];
/** The sections that stand for one kind of book: one such book opens straight away. */
const KIND_OF: Partial<Record<ShelfSection, string>> = { akten: "akte", hefte: "hefte" };

const NAV_KEY = "folio.navCollapsed";
const FAV_KEY = "folio.favOpen";
/** Title of the introduction book (made by `create_guide_book`). */
const GUIDE_TITLE = "Willkommen bei Folio";

/** How many tasks "Meine Aufgaben" has, and how many are due today or late. */
/** Mentions are looked for this often too: a colleague's comment changes no page. */
const MENTIONS_EVERY_MS = 60_000;

function useTaskCount(shelfPath: string | null, user: string | undefined, openPage: string | null) {
  const [count, setCount] = useState({ total: 0, urgent: 0, reviews: 0, mentions: 0, fresh: [] as MyMention[], open: [] as MyMention[] });
  const last = useRef<{ tasks: number; urgent: number; reviews: number; mentions: MyMention[] }>({
    tasks: 0,
    urgent: 0,
    reviews: 0,
    mentions: [],
  });
  const openRef = useRef(openPage);
  openRef.current = openPage;
  /** The badge from what was read last ("Gesehen" needs no new look through all books). */
  const recount = useCallback((fresh: MyMention[] = []) => {
    const open = unseen(last.current.mentions);
    setCount((old) => ({
      total: last.current.tasks + open.length,
      urgent: last.current.urgent,
      reviews: last.current.reviews,
      mentions: open.length,
      fresh: fresh.length ? fresh : old.fresh,
      open,
    }));
  }, []);
  const load = useCallback(() => {
    try {
      Promise.all([
        myTasks(),
        Promise.resolve()
          .then(myMentions)
          .catch(() => [] as MyMention[]),
        Promise.resolve()
          .then(reviewPages)
          .catch(() => []),
      ]).then(
        ([tasks, mentions, reviews]) => {
          last.current = {
            tasks: tasks.length,
            urgent: tasks.filter((t) => ["late", "today"].includes(groupOf(t))).length,
            reviews: toCheck(Array.isArray(reviews) ? reviews : []).filter((r) => reviewState(r.due) === "late").length,
            mentions: mentions ?? [],
          };
          // Not on the page being written right now (typing "@Chris …" there is no news).
          const fresh = takeNew(mentions ?? [], user ?? "").filter((m) => m.comment || m.pageId !== openRef.current);
          recount(fresh);
        },
        () => {},
      );
    } catch {
      // no backend (tests, preview)
    }
  }, [recount, user]);
  useEffect(load, [load, shelfPath, user]);
  useEffect(() => {
    const every = setInterval(load, MENTIONS_EVERY_MS);
    return () => clearInterval(every);
  }, [load]);
  // Pages change all the time while typing: count again a moment after the last change.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useShelfChanged(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, 2000);
  });
  useEffect(() => {
    const seen = () => recount();
    window.addEventListener(TASKS_CHANGED, load);
    window.addEventListener(REVIEWS_CHANGED, load);
    window.addEventListener(MENTIONS_SEEN, seen);
    return () => {
      window.removeEventListener(TASKS_CHANGED, load);
      window.removeEventListener(REVIEWS_CHANGED, load);
      window.removeEventListener(MENTIONS_SEEN, seen);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load, recount]);
  return count;
}

/** Number of books and pages for the footer of the navigation. */
function useLibraryStats(shelfPath: string | null) {
  const [stats, setStats] = useState<{ books: number; pages: number; favorites: BookSummary[] } | null>(null);
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!shelfPath) return;
    const mine = ++seq.current;
    scanShelf().then(
      (books) => {
        // A slower, older scan (e.g. of the area before) must not win.
        if (mine !== seq.current) return;
        setStats({
          books: books.length,
          pages: books.reduce((n, b) => n + b.pageCount, 0),
          favorites: books.filter((b) => b.favorite).sort((a, b) => a.title.localeCompare(b.title, "de")),
        });
      },
      () => mine === seq.current && setStats(null),
    );
  }, [shelfPath]);
  useEffect(() => {
    setStats(null);
    load();
  }, [load]);
  useShelfChanged(load);
  useEffect(() => {
    window.addEventListener(LIBRARY_CHANGED, load);
    return () => window.removeEventListener(LIBRARY_CHANGED, load);
  }, [load]);
  return stats;
}

/** The app window, or null outside the desktop app (tests, a plain browser). */
function appWindow() {
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
}

export function WindowButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = appWindow();
    if (!win) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const check = () => win.isMaximized?.().then(setMaximized, () => {});
    check();
    win
      .onResized?.(check)
      .then((fn) => (disposed ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  // Close goes through onCloseRequested, so an open page is saved first.
  return (
    <div className="win-buttons">
      <button type="button" aria-label="Minimieren" onClick={() => void appWindow()?.minimize()}>
        <Minus size={16} />
      </button>
      <button type="button" aria-label={maximized ? "Wiederherstellen" : "Maximieren"} onClick={() => void appWindow()?.toggleMaximize()}>
        {maximized ? <Copy size={13} /> : <Square size={13} />}
      </button>
      <button type="button" className="win-close" aria-label="Schließen" onClick={() => void appWindow()?.close()}>
        <X size={16} />
      </button>
    </div>
  );
}

/**
 * The frame around everything: the library navigation on the left, the title bar
 * (search, look, window buttons) on top, the shelf or the open book below it.
 */
/** The quick note's keys, in all programs. */
const GLOBAL_NOTE_KEYS = "CommandOrControl+Alt+N";
/** Sent by the tray menu's "Schnellnotiz" (see background.rs). */
const QUICK_NOTE_EVENT = "folio-quick-note";

/** How often Folio looks for a newer version while it runs. */
const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;

/** A newer Folio on GitHub (looked for at the start and once a day; quiet when offline). */
function useUpdate(): Update | null {
  const [update, setUpdate] = useState<Update | null>(null);
  // Off unless switched on under Einstellungen → Allgemein.
  const [on, setOn] = useState(updateCheckOn);
  useEffect(() => onUpdateCheckChange(() => setOn(updateCheckOn())), []);
  useEffect(() => {
    if (!on) {
      setUpdate(null);
      return;
    }
    let cancelled = false;
    const look = () =>
      void Promise.resolve()
        .then(() => getVersion())
        .then((v) => newerRelease(v))
        .then((u) => !cancelled && setUpdate(u))
        .catch(() => {});
    look();
    const every = setInterval(look, UPDATE_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(every);
    };
  }, [on]);
  return update;
}

/** How often an unreachable team folder is checked again. */
const TEAM_RETRY_MS = 15_000;

export function AppShell({ children }: { children: ReactNode }) {
  const { view, shelfPath, openShelf, openBook, requestLeave, team, switchArea, refreshTeam } = useApp();
  // A new installation: the assistant opens by itself (until gone through or turned off).
  const [setupLater, setSetupLater] = useState(false);
  const showSetup = !!team?.showSetup && !setupLater;
  const area = team?.area ?? "privat";
  const update = useUpdate();
  // The team folder is out of reach (network, VPN): say so, keep checking, and open
  // the team books again on their own once it is back.
  const teamAway = area === "team" && !!team && !!team.teamPath && !team.teamReachable;
  const wasAway = useRef(false);
  useEffect(() => {
    if (!teamAway) return;
    const every = setInterval(() => void refreshTeam?.(), TEAM_RETRY_MS);
    return () => clearInterval(every);
  }, [teamAway, refreshTeam]);
  useEffect(() => {
    if (teamAway) wasAway.current = true;
    else if (wasAway.current) {
      wasAway.current = false;
      // Open pages are saved first; if the folder is gone again at once, keep checking.
      if (area === "team" && switchArea)
        requestLeave(
          () =>
            void Promise.resolve()
              .then(() => switchArea("team"))
              .catch(() => refreshTeam?.()),
        );
    }
  }, [teamAway, area, switchArea, requestLeave, refreshTeam]);
  const toArea = (a: "privat" | "team") => {
    if (a === area || !switchArea) return;
    requestLeave(() => {
      switchArea(a).catch((e) => setNoteError(e instanceof Error ? e.message : String(e)));
    });
  };
  const stats = useLibraryStats(shelfPath);
  const taskCount = useTaskCount(shelfPath, team?.userName, view.kind === "book" ? view.pageId : null);
  const backup = useBackupInfo(shelfPath);
  const backupWarning = backupProblem(backup.info);
  // An open book belongs to the shelf.
  // A broken view starts afresh as soon as another one is shown.
  const viewKey = JSON.stringify(view);
  const current: ShelfSection = view.kind === "shelf" ? (view.section ?? "shelf") : "shelf";

  // What is shown now: a scan that comes back after the user went elsewhere does nothing.
  const viewRef = useRef(view);
  viewRef.current = view;
  const stillHere = () => {
    const at = viewRef.current;
    return () => viewRef.current === at;
  };
  const go = (section: ShelfSection) =>
    requestLeave(() => {
      const kind = KIND_OF[section];
      if (!kind) return openShelf(section);
      // Incidents, Akten: the only book of that kind opens straight away, else the list of them.
      const here = stillHere();
      scanShelf().then(
        (books) => {
          if (!here()) return;
          const ofKind = books.filter((b) => b.kind === kind);
          if (ofKind.length === 1) openBook(ofKind[0].id);
          else openShelf(section);
        },
        () => here() && openShelf(section),
      );
    });
  /**
   * Hilfe: the introduction book. In the team area the team's own copy if there is one, else
   * the one in the own books (nothing is written into the shared folder for it). Made once
   * if there is none.
   */
  const helping = useRef(false);
  const help = () => {
    if (helping.current) return;
    helping.current = true;
    requestLeave(() => {
      const isGuide = (b: BookSummary) => b.title === GUIDE_TITLE || b.id.split("/").pop() === GUIDE_TITLE;
      const here = stillHere();
      (async () => {
        let guide = (await scanShelf()).find(isGuide);
        if (!here()) return;
        if (!guide && area === "team" && switchArea) {
          await switchArea("privat");
          guide = (await scanShelf()).find(isGuide);
        }
        if (!guide) {
          guide = await createGuideBook();
          libraryChanged();
        }
        openBook(guide.id);
      })()
        .catch((e) => setNoteError(`Einführungsbuch ließ sich nicht öffnen: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => (helping.current = false));
    });
    // A guard that keeps the user (unsaved page) never calls back: allow the next click.
    setTimeout(() => {
      if (helping.current) helping.current = false;
    }, 15_000);
  };
  const [favOpen, setFavOpen] = useState(() => localStorage.getItem(FAV_KEY) !== "0");
  const toggleFav = () =>
    setFavOpen((o) => {
      try {
        localStorage.setItem(FAV_KEY, o ? "0" : "1");
      } catch {
        // storage unavailable: just not remembered
      }
      return !o;
    });
  const [noteError, setNoteError] = useState<string | null>(null);
  const newNote = useCallback(
    () =>
      requestLeave(() => {
        const now = new Date();
        quickNote(noteTitle(now), noteTime(now))
          .then(async ({ pageId, area: where }) => {
            // Notes are private: from the team area, Folio changes over to them.
            if (team && where !== team.area && switchArea) await switchArea(where);
            // A copy read ahead would lack the new time heading.
            forget([pageId]);
            // Ready to type under the new time heading (an editor showing it already reloads).
            requestEditAtEnd(pageId);
            openBook(bookOfPage(pageId), pageId);
          })
          .catch((e) => setNoteError(`Notiz konnte nicht angelegt werden: ${e instanceof Error ? e.message : String(e)}`));
      }),
    [requestLeave, openBook, team, switchArea],
  );
  // Ctrl+Alt+N: a quick note from anywhere in the app, and (unless switched off) from any
  // other program too: Folio comes forward, also out of the notification area.
  const noteRef = useRef(newNote);
  noteRef.current = newNote;
  const globalNote = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        // Taken by the shortcut for all programs already (one note, not two).
        if (!globalNote.current) newNote();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newNote]);
  useEffect(() => {
    const forward = () => {
      const win = appWindow();
      void Promise.resolve()
        .then(() => win?.show())
        .then(() => win?.unminimize())
        .then(() => win?.setFocus())
        .catch(() => {});
    };
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void Promise.resolve()
      .then(() => listen(QUICK_NOTE_EVENT, () => noteRef.current()))
      .then((fn) => (disposed ? fn?.() : (unlisten = fn)))
      .catch(() => {});
    if (globalNoteOn()) {
      void Promise.resolve()
        .then(() =>
          registerShortcut(GLOBAL_NOTE_KEYS, (e) => {
            if (e.state !== "Pressed") return;
            forward();
            noteRef.current();
          }),
        )
        .then(() => {
          // Gone meanwhile (the window was rebuilt): give the keys back right away.
          if (disposed) return unregisterShortcut(GLOBAL_NOTE_KEYS);
          globalNote.current = true;
        })
        // Another program has these keys: Folio's own window still takes them.
        .catch(() => {});
    }
    return () => {
      disposed = true;
      unlisten?.();
      if (globalNote.current) {
        globalNote.current = false;
        void Promise.resolve()
          .then(() => unregisterShortcut(GLOBAL_NOTE_KEYS))
          .catch(() => {});
      }
    };
  }, []);
  const [collapsed, setCollapsed] = useState(() => readFlag(NAV_KEY));
  // The entries switched off in the settings (Bücherregal and Einstellungen always stay).
  const [hidden, setHidden] = useState(navHidden);
  useEffect(() => onNavChange(() => setHidden(navHidden())), []);
  const toggleNav = () =>
    setCollapsed((c) => {
      writeFlag(NAV_KEY, !c);
      return !c;
    });

  const item = ({ section, label, Icon }: (typeof NAV)[number]) => (
    <button
      key={section}
      type="button"
      className={`nav-item${current === section ? " active" : ""}`}
      aria-current={current === section ? "page" : undefined}
      title={collapsed ? label : undefined}
      onClick={() => go(section)}
    >
      <Icon size={18} strokeWidth={1.6} />
      <span>{label}</span>
      {section === "tasks" && taskCount.total > 0 && (
        <span
          className={`nav-count${taskCount.urgent ? " urgent" : ""}`}
          title={taskCount.urgent ? `${taskCount.urgent} fällig oder überfällig` : undefined}
        >
          {taskCount.total}
        </span>
      )}
    </button>
  );

  const overlay = useDialogOverlay();
  return (
    <div className={`app-shell${collapsed ? " nav-collapsed" : ""}`}>
      <aside className="app-nav" aria-label="Navigation">
        <div className="app-brand" data-tauri-drag-region>
          <Leaf size={24} strokeWidth={1.6} className="brand-leaf" />
          <span>Folio</span>
          <button
            type="button"
            className="icon-btn nav-toggle"
            aria-label={collapsed ? "Navigation ausklappen" : "Navigation einklappen"}
            aria-expanded={!collapsed}
            title={collapsed ? "Navigation ausklappen" : "Navigation einklappen"}
            onClick={toggleNav}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        {team?.teamPath && (
          <div className="area-switch" role="group" aria-label="Bereich">
            <button
              type="button"
              className={area === "privat" ? "active" : ""}
              aria-pressed={area === "privat"}
              title="Privat: deine eigenen Bücher, nur auf diesem Rechner"
              onClick={() => toArea("privat")}
            >
              <User size={16} strokeWidth={1.7} />
              <span>Privat</span>
            </button>
            <button
              type="button"
              className={`${area === "team" ? "active" : ""}${team.teamReachable ? "" : " unreachable"}`}
              aria-pressed={area === "team"}
              title={team.teamReachable ? `Gemeinsame Bücher: ${team.teamPath}` : `Team-Ordner nicht erreichbar: ${team.teamPath}`}
              onClick={() => toArea("team")}
            >
              {team.teamReachable ? <Users size={16} strokeWidth={1.7} /> : <WifiOff size={16} strokeWidth={1.7} />}
              <span>Team</span>
            </button>
          </div>
        )}
        <nav className="nav-group">
          {NAV.filter((n) => !hidden.has(n.section)).map(item)}
          {area === "team" && !hidden.has("team") && item({ section: "team", label: "Team-Übersicht", Icon: UsersRound })}
        </nav>
        {!hidden.has("favorites") && (
          <>
            <div className="nav-sep" />
            <div className="nav-favs">
              <div className="nav-fav-head">
                {item({ section: "favorites", label: "Favoriten", Icon: Star })}
                {!collapsed && (stats?.favorites.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className="icon-btn nav-fav-toggle"
                    aria-label={favOpen ? "Favoritenliste einklappen" : "Favoritenliste ausklappen"}
                    aria-expanded={favOpen}
                    onClick={toggleFav}
                  >
                    {favOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>
                )}
              </div>
              {!collapsed && favOpen && (stats?.favorites.length ?? 0) > 0 && (
                <ul className="nav-fav-list" aria-label="Favoriten-Bücher">
                  {stats!.favorites.map((b) => (
                    <li key={b.id}>
                      <button type="button" className="nav-fav" title={b.title} onClick={() => requestLeave(() => openBook(b.id))}>
                        <span className="nav-fav-swatch" style={{ background: b.color }} aria-hidden="true" />
                        <span>{b.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
        <div className="nav-sep" />
        <nav className="nav-group">{NAV_ADMIN.filter((n) => !hidden.has(n.section)).map(item)}</nav>
        <div className="nav-footer" title={collapsed && stats ? `${stats.books} Bücher · ${stats.pages} Seiten` : undefined}>
          <Database size={20} strokeWidth={1.4} />
          <div>
            <div>{area === "team" ? "Team-Bibliothek" : "Bibliothek"}</div>
            <small>{stats ? `${stats.books} ${stats.books === 1 ? "Buch" : "Bücher"} · ${stats.pages} Seiten` : " "}</small>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="titlebar" data-tauri-drag-region>
          <div className="titlebar-spacer" data-tauri-drag-region />
          <button type="button" className="titlebar-search" onClick={() => window.dispatchEvent(new CustomEvent("buchapp:open-search"))}>
            <Search size={16} strokeWidth={1.6} />
            <span>In allen Büchern suchen …</span>
            <kbd>Strg + K</kbd>
          </button>
          <div className="titlebar-actions" data-tauri-drag-region>
            <button type="button" className="titlebar-note" title="Schnellnotiz im Buch „Eingang“ (Strg+Alt+N)" onClick={newNote}>
              <SquarePen size={15} />
              <span>Schnellnotiz</span>
            </button>
            <Bell
              mentions={taskCount.open}
              urgent={taskCount.urgent}
              reviews={taskCount.reviews}
              backup={backupWarning}
              update={update}
              onUpdate={() => update && void openUrl(update.url).catch(() => {})}
              onMention={(m) =>
                requestLeave(() => {
                  markSeen(m);
                  if (m.comment) requestComment(m.pageId, m.comment);
                  if (m.area !== area && switchArea)
                    switchArea(m.area).then(
                      () => openBook(m.bookId, m.pageId),
                      (e) => setNoteError(e instanceof Error ? e.message : String(e)),
                    );
                  else openBook(m.bookId, m.pageId);
                })
              }
              onTasks={() => go("tasks")}
              onBackups={() => go("backups")}
            />
            <button type="button" className="icon-btn" aria-label="Hilfe" title="Hilfe: Einführungsbuch öffnen" onClick={help}>
              <CircleHelp size={18} strokeWidth={1.7} />
            </button>
            <ThemeIconButton className="icon-btn">
              {(t) => (t === "dark" ? <Moon size={17} /> : t === "light" ? <Sun size={17} /> : <Monitor size={17} />)}
            </ThemeIconButton>
            <WindowButtons />
          </div>
        </header>
        {area === "team" && team?.readOnly && (
          <div className="shelf-error app-error app-info" role="status">
            <span>Nur lesen: Du hast im Team-Ordner keine Schreibrechte. Bücher lassen sich ansehen, aber nicht ändern.</span>
          </div>
        )}
        {area === "team" && team?.newerVersion && (
          <div className="shelf-error app-error" role="alert">
            <span>
              Im Team-Ordner wurde schon Folio {team.newerVersion} benutzt. Bitte aktualisiere Folio, bevor du hier etwas änderst; eine
              ältere Version kann Neues falsch lesen.
            </span>
          </div>
        )}
        {noteError && (
          <div className="shelf-error app-error" role="alert">
            <span>{noteError}</span>
            <button type="button" aria-label="Meldung schließen" onClick={() => setNoteError(null)}>
              ×
            </button>
          </div>
        )}
        <AppTabs />
        {showSetup && team && (
          <div {...overlay}>
            <SetupWizard
              firstRun
              // A team folder named in team.txt next to Folio is taken over.
              initial={{
                name: team.userName,
                shelf: team.ownShelf ?? shelfPath,
                backup: team.backupPath ?? null,
                team: team.teamPath ?? team.presetTeam ?? null,
              }}
              onCancel={(off) => {
                setSetupLater(true);
                if (off)
                  void Promise.resolve()
                    .then(() => finishSetup(true))
                    .catch(() => {});
              }}
              onDone={() => {
                setSetupLater(true);
                void Promise.resolve()
                  .then(() => finishSetup(false))
                  .catch(() => {})
                  .then(() => refreshTeam?.());
              }}
            />
          </div>
        )}
        <div className="app-content">
          {teamAway ? (
            <div className="team-away" role="alert" aria-label="Team-Ordner nicht erreichbar">
              <WifiOff size={36} strokeWidth={1.5} aria-hidden />
              <h2>Team-Ordner nicht erreichbar</h2>
              <p>
                Folio kommt gerade nicht an <code>{team.teamPath}</code>. Ist das Netzwerk oder das VPN verbunden?
                <br />
                Folio prüft es weiter und öffnet die Team-Bücher von selbst, sobald der Ordner wieder da ist.
              </p>
              <div className="team-away-actions">
                <button type="button" className="btn-secondary" onClick={() => void refreshTeam?.()}>
                  Jetzt prüfen
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => requestLeave(() => void switchArea?.("privat")?.catch(() => {}))}
                >
                  Zu meinen Büchern
                </button>
              </div>
            </div>
          ) : (
            <ErrorBoundary resetKey={viewKey} onHome={() => go("home")}>
              <UndoProvider>{children}</UndoProvider>
            </ErrorBoundary>
          )}
        </div>
        <Reminders
          urgentTasks={taskCount.urgent}
          newMentions={taskCount.fresh}
          backupProblem={backupWarning}
          onShowTasks={() => go("tasks")}
          onShowBackups={() => go("backups")}
        />
      </div>
    </div>
  );
}

/** A frame with only the title bar (first start, before a shelf is chosen). */
export function BareFrame({ children }: { children: ReactNode }) {
  return (
    <div className="bare-frame">
      <header className="titlebar bare" data-tauri-drag-region>
        <div className="app-brand" data-tauri-drag-region>
          <BookOpen size={22} strokeWidth={1.5} />
          <span>Folio</span>
        </div>
        <div className="titlebar-actions" data-tauri-drag-region>
          <WindowButtons />
        </div>
      </header>
      <div className="bare-content">{children}</div>
    </div>
  );
}
