//! Backups: scheduled and manual, restoring, and their settings.

use super::*;

/// Makes a backup of the open shelf in the background when the schedule says one is due
/// (on opening a shelf and every few minutes while Folio runs).
pub fn backup_if_due(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.backing_up.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let by = me_of(&state).user;
    let app = app.clone();
    std::thread::spawn(move || {
        // Both areas, whichever is open: the own books and the team folder (when reachable).
        for area in [Area::Privat, Area::Team] {
            let state = app.state::<AppState>();
            if state.restoring.load(std::sync::atomic::Ordering::SeqCst) {
                break;
            }
            let Ok(target) = area_backup(&app, area) else { continue };
            if target.custom && !target.dir.is_dir() {
                eprintln!("Der Backup-Ordner {} ist nicht erreichbar.", target.dir.display());
                continue;
            }
            match crate::backup::due_changed(&target.root, &target.dir, &now_stamp(), target.schedule, &by) {
                Ok(crate::backup::Due::Made(_)) => {
                    if area == Area::Team
                        && let Some(last) = crate::backup::last_backup(&target.dir)
                    {
                        let _ = crate::backup::note_team_backup(&target.root, &last);
                    }
                    renew_lesekopie(&target.root, &target.dir, area);
                }
                Ok(_) => {}
                Err(e) => eprintln!("Sicherung von {} fehlgeschlagen: {e}", target.root.display()),
            }
        }
        app.state::<AppState>().backing_up.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// Where and how an area's shelf is backed up.
struct AreaBackup {
    root: PathBuf,
    dir: PathBuf,
    /// A folder chosen (else: next to the shelf).
    custom: bool,
    schedule: crate::backup::Schedule,
}

/// The own books: folder and schedule from the user's settings. The team folder: from the
/// team's settings in the team folder, the same for everybody.
fn area_backup(app: &AppHandle, area: Area) -> Result<AreaBackup, String> {
    let root = area_path(app, area)?;
    let default = || crate::backup::backup_dir(&root).map_err(|e| e.to_string());
    match area {
        Area::Privat => {
            let loc = settings_location(app)?;
            let chosen = settings::load_backup(&loc);
            let (dir, custom) = match chosen {
                Some(d) => (d, true),
                None => (default()?, false),
            };
            Ok(AreaBackup { schedule: settings::load_schedule(&loc), root, dir, custom })
        }
        Area::Team => {
            let team = crate::backup::load_team(&root);
            let chosen = team.folder.as_deref().map(str::trim).filter(|f| !f.is_empty()).map(PathBuf::from);
            let (dir, custom) = match chosen {
                Some(d) => (d, true),
                None => (default()?, false),
            };
            Ok(AreaBackup { schedule: team.schedule(), root, dir, custom })
        }
    }
}

/// Local time as `YYYY-MM-DD HH-MM-SS` (for backup names).
/// Brings the Lesekopie beside the backups up to date (a failure only loses the copy).
fn renew_lesekopie(root: &Path, dir: &Path, area: Area) {
    let out = dir.join(crate::lesekopie::IN_BACKUPS);
    if let Err(e) = crate::lesekopie::export(root, &out, area_title(area), &shown_now()) {
        eprintln!("Lesekopie in {} nicht erneuert: {e}", out.display());
    }
}

fn area_title(area: Area) -> &'static str {
    match area {
        Area::Privat => "Meine Bücher",
        Area::Team => "Team",
    }
}

fn shown_now() -> String {
    chrono::Local::now().format("%d.%m.%Y %H:%M").to_string()
}

fn now_stamp() -> String {
    chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string()
}

/// Where the backups of the open shelf go, and whether that is a chosen folder.
fn backup_target(app: &AppHandle, state: &AppState, _root: &Path) -> Result<(PathBuf, bool), String> {
    let t = area_backup(app, area_of(state))?;
    Ok((t.dir, t.custom))
}

/// The backup folder of the open shelf, refusing a chosen one that is not there.
fn reachable_backup_dir(app: &AppHandle, state: &AppState) -> Result<PathBuf, String> {
    let (dir, custom) = backup_target(app, state, &root_of(state)?)?;
    if custom && !dir.is_dir() {
        return Err(format!(
            "Der Backup-Ordner {} ist nicht erreichbar. Ist das Laufwerk oder der USB-Stick angeschlossen?",
            dir.display()
        ));
    }
    Ok(dir)
}

/// Backs the shelf up now; returns the zip's path.
#[tauri::command]
pub async fn backup_now(app: AppHandle, state: State<'_, AppState>) -> Result<String, String> {
    let dir = reachable_backup_dir(&app, &state)?;
    let area = area_of(&state);
    let keep = area_backup(&app, area).map(|t| t.schedule.keep).unwrap_or(crate::backup::KEEP);
    let root = root_of(&state)?;
    let zip = crate::backup::make(&root, &dir, &now_stamp(), keep, &me_of(&state).user, None).map_err(|e| e.to_string())?;
    if area == Area::Team
        && let Some(last) = crate::backup::last_backup(&dir)
    {
        let _ = crate::backup::note_team_backup(&root, &last);
    }
    renew_lesekopie(&root, &dir, area);
    Ok(zip.to_string_lossy().into_owned())
}

/// The books in a backup (to open one of them as a copy).
#[tauri::command]
pub async fn list_backup_books(path: String) -> Result<Vec<crate::backup::BackupBook>, String> {
    crate::backup::books_in(Path::new(&path)).map_err(|e| e.to_string())
}

/// Opens one book of a backup as a copy beside the current one; the rest of the shelf stays.
#[tauri::command]
pub async fn open_backup_book(state: State<'_, AppState>, path: String, book_id: String) -> Result<BookSummary, String> {
    let root = root_of(&state)?;
    let id = crate::backup::copy_book_out(Path::new(&path), &book_id, &root).map_err(|e| e.to_string())?;
    mark_own(&state, &id);
    log(&state, "aus Sicherung geöffnet", &id, "");
    let book = s(shelf::ops::summary(&root, &id));
    indexed(&state, &[&id], book)
}

/// Puts a backup (a zip) back into the open shelf. What is there now is backed up first
/// ("… vor Wiederherstellung"); refused while someone else is editing in this shelf.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<String, String> {
    let root = root_of(&state)?;
    let me = me_of(&state);
    let busy = |root: &Path| -> Option<String> {
        locks::others(root, &me, locks::shelf_now(root)).into_iter().next().map(|l| {
            format!(
                "{} bearbeitet gerade „{}“. Eine Sicherung lässt sich erst einspielen, wenn niemand im Regal schreibt.",
                l.user,
                if l.page_id == locks::SHELF { "das ganze Regal".to_string() } else { title_of(&l.page_id) }
            )
        })
    };
    if let Some(why) = busy(&root) {
        return Err(why);
    }
    let dir = reachable_backup_dir(&app, &state)?;
    if crate::backup::inside_each_other(&root, &dir) {
        return Err(format!(
            "Der Backup-Ordner {} liegt im Regal. Bitte zuerst einen Ordner außerhalb des Regals wählen.",
            dir.display()
        ));
    }
    if state.restoring.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err(RESTORING.to_string());
    }
    // Others do not start editing meanwhile (for up to two hours; the lock goes with the swap).
    let _ = locks::hold_shelf(&root, &me, locks::shelf_now(&root), 2 * 60 * 60 * 1000);
    // Our own writes: the watcher stays quiet until the index is rebuilt below.
    for b in shelf::scan::scan_shelf(&root).unwrap_or_default() {
        mark_own(&state, &b.id);
    }
    let check = || busy(&root).map_or(Ok(()), |why| Err(std::io::Error::other(why)));
    let result = crate::backup::restore(&root, Path::new(&path), &dir, &now_stamp(), &check);
    locks::release(&root, locks::SHELF, &me);
    state.restoring.store(false, std::sync::atomic::Ordering::SeqCst);
    let before = result.map_err(|e| e.to_string())?;
    // The shelf is another now: index, watcher and the program's view start afresh.
    open_shelf(&app, &state, root);
    let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or(path.clone());
    log(&state, "Sicherung eingespielt", &name, &format!("vorher gesichert: {}", before.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
    Ok(before.to_string_lossy().into_owned())
}

/// The backup folder and how its backups look.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    dir: String,
    /// The user chose the folder (else: next to the shelf).
    custom: bool,
    /// The folder is there (a chosen folder on a removed drive is not).
    reachable: bool,
    /// When the newest backup was made (Unix ms).
    last: Option<u64>,
    count: usize,
    /// Backups of the team shelf always go next to it.
    team: bool,
    /// Hours between automatic backups (0 = none, 24 = daily).
    every_hours: u32,
    /// How many backups are kept.
    keep: usize,
    /// Who made the newest backup (when Folio noted it).
    last_by: Option<String>,
    /// Books kept out of the backups, with their size.
    not_backed_up: Vec<KeptOut>,
    /// The start page of the Lesekopie beside the backups, once there is one.
    lesekopie: Option<String>,
}

#[derive(Serialize)]
pub struct KeptOut {
    title: String,
    bytes: u64,
}

#[tauri::command]
pub async fn backup_info(app: AppHandle, state: State<'_, AppState>) -> Result<BackupInfo, String> {
    let area = area_of(&state);
    let target = area_backup(&app, area)?;
    let (dir, custom, schedule) = (target.dir, target.custom, target.schedule);
    let reachable = !custom || dir.is_dir();
    let (last, count) = if reachable { crate::backup::status(&dir) } else { (None, 0) };
    let noted = if reachable { crate::backup::last_backup(&dir) } else { None }
        .or_else(|| (area == Area::Team).then(|| crate::backup::team_last_backup(&target.root)).flatten());
    Ok(BackupInfo {
        last_by: noted.map(|l| l.by).filter(|b| !b.is_empty()),
        dir: dir.to_string_lossy().into_owned(),
        custom,
        reachable,
        last,
        count,
        team: area_of(&state) == Area::Team,
        every_hours: schedule.every_hours,
        keep: schedule.keep,
        not_backed_up: root_of(&state)
            .map(|root| crate::backup::not_backed_up(&root))
            .unwrap_or_default()
            .into_iter()
            .map(|(title, bytes)| KeptOut { title, bytes })
            .collect(),
        lesekopie: reachable
            .then(|| dir.join(crate::lesekopie::IN_BACKUPS).join("index.html"))
            .filter(|p| p.is_file())
            .map(|p| p.to_string_lossy().into_owned()),
    })
}

/// Sets how often backups are made on their own and how many are kept.
#[tauri::command]
pub async fn set_backup_schedule(app: AppHandle, state: State<'_, AppState>, every_hours: u32, keep: usize) -> Result<(), String> {
    if area_of(&state) == Area::Team {
        // The team's: in the team folder, for everybody.
        let root = root_of(&state)?;
        let team = crate::backup::TeamBackup { every_hours: Some(every_hours), keep: Some(keep), ..crate::backup::load_team(&root) };
        crate::backup::save_team(&root, &team).map_err(|e| e.to_string())?;
        log(&state, "Sicherung eingestellt", "", &format!("alle {every_hours} Std., {keep} behalten"));
    } else {
        let loc = settings_location(&app)?;
        settings::save_schedule(&loc, crate::backup::Schedule { every_hours, keep }).map_err(|e| e.to_string())?;
    }
    // A shorter interval may make one due right away.
    backup_if_due(&app);
    Ok(())
}

/// Sets (or with `None` resets to "next to the shelf") the own backup folder.
#[tauri::command]
pub async fn set_backup_path(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let loc = settings_location(&app)?;
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).map(PathBuf::from);
    if let (Some(p), Ok(root)) = (&path, root_of(&state)) {
        backup_folder_allowed(&root, p)?;
    }
    if let Some(p) = &path {
        std::fs::create_dir_all(p).map_err(|e| format!("Der Ordner {} lässt sich nicht anlegen: {e}", p.display()))?;
    }
    if area_of(&state) == Area::Team {
        // The team's folder: in the team folder, for everybody.
        let root = root_of(&state)?;
        let team = crate::backup::TeamBackup { folder: path.map(|p| p.to_string_lossy().into_owned()), ..crate::backup::load_team(&root) };
        crate::backup::save_team(&root, &team).map_err(|e| e.to_string())?;
        log(&state, "Backup-Ordner geändert", "", team.folder.as_deref().unwrap_or("neben dem Team-Ordner"));
        return Ok(());
    }
    settings::save_backup(&loc, path.as_deref()).map_err(|e| e.to_string())
}

/// A backup folder must not lie inside the shelf (a restore would put it aside, and every
/// backup would end up in the next one), nor the shelf inside it.
pub(super) fn backup_folder_allowed(root: &Path, dir: &Path) -> Result<(), String> {
    if crate::backup::inside_each_other(root, dir) {
        return Err(format!(
            "{} liegt im Regal {} (oder umgekehrt). Bitte einen Ordner außerhalb des Regals wählen, am besten auf einem anderen Laufwerk.",
            dir.display(),
            root.display()
        ));
    }
    Ok(())
}

/// Opens the backup folder in the file manager.
#[tauri::command]
pub async fn open_backups(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = reachable_backup_dir(&app, &state)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// Writes a Lesekopie of the open shelf into `folder` (in a subfolder "Folio Lesekopie"), e.g. on
/// a USB stick. Returns what was written.
#[tauri::command]
pub async fn export_lesekopie(state: State<'_, AppState>, folder: String) -> Result<crate::lesekopie::Made, String> {
    let folder = PathBuf::from(folder.trim());
    if !folder.is_absolute() {
        return Err(format!("Kein gültiger Ordner: {}", folder.display()));
    }
    let area = area_of(&state);
    let name = match area {
        Area::Privat => "Folio Lesekopie",
        Area::Team => "Folio Lesekopie Team",
    };
    let root = root_of(&state)?;
    let made = crate::lesekopie::export(&root, &folder.join(name), area_title(area), &shown_now()).map_err(|e| e.to_string())?;
    log(&state, "Lesekopie erstellt", "", &folder.join(name).to_string_lossy());
    Ok(made)
}

/// Opens the start page of a Lesekopie in the browser (only a Lesekopie's `index.html`).
#[tauri::command]
pub async fn open_lesekopie(app: AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = PathBuf::from(path);
    let ok = path.file_name().is_some_and(|n| n == "index.html")
        && path.parent().is_some_and(|d| d.join(crate::lesekopie::MARKER).is_file());
    if !ok {
        return Err(format!("Keine Lesekopie: {}", path.display()));
    }
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}
