//! Setup and settings: shelf folder, user name, team folder, switching areas, opening a shelf.

use super::*;

#[tauri::command]
pub async fn get_shelf_path(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let root = state.root.lock().map_err(|e| e.to_string())?;
    Ok(root.as_ref().map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn set_shelf_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let path = PathBuf::from(path);
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    // A new (empty) shelf gets the standard Regal and the introduction book.
    s(shelf::guide::prepare_shelf(&path))?;
    let loc = settings_location(&app)?;
    settings::save_shelf(&loc, &path).map_err(|e| e.to_string())?;
    settings::update(&loc.dir, |s| s.area = None).map_err(|e| e.to_string())?;
    leave_shelf(&state);
    *state.area.lock().map_err(|e| e.to_string())? = Area::Privat;
    open_shelf(&app, &state, path);
    Ok(())
}

/// If `path` (or the open shelf) is Folio's own program folder: the subfolder to take instead.
#[tauri::command]
pub async fn shelf_folder_suggestion(state: State<'_, AppState>, path: Option<String>) -> Result<Option<String>, String> {
    let dir = match path {
        Some(p) => PathBuf::from(p),
        None => match root_of(&state) {
            Ok(r) => r,
            Err(_) => return Ok(None),
        },
    };
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    Ok(settings::is_program_folder(&dir, exe_dir.as_deref())
        .then(|| dir.join(settings::PORTABLE_SHELF).to_string_lossy().into_owned()))
}

/// Where the settings live: next to the exe in portable mode, else the app config folder.
pub fn settings_location(app: &AppHandle) -> Result<settings::Location, String> {
    let program = std::env::current_exe()
        .ok()
        .map(|exe| settings::program_file(exe, std::env::var_os("APPIMAGE")));
    if let Some(dir) = program.as_deref().and_then(settings::portable_dir) {
        return Ok(settings::Location { dir, portable: true });
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(settings::Location { dir, portable: false })
}

/// Gives up this program's locks in the open shelf (before switching or closing).
pub fn leave_shelf(state: &AppState) {
    if let Ok(root) = root_of(state) {
        locks::release_all(&root, &me_of(state));
    }
}

/// Name, team folder and the open area, for the settings and the navigation.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamInfo {
    user_name: String,
    /// The name from the login, shown as a hint.
    login_name: String,
    team_path: Option<String>,
    /// Whether the team folder can be reached right now.
    team_reachable: bool,
    area: Area,
    /// The team area is open but this program may not write there (read-only share).
    read_only: bool,
    /// A newer Folio already used the team folder.
    newer_version: Option<String>,
    /// The own shelf (also while the team area is open).
    own_shelf: Option<String>,
    /// The own backup folder, when the user chose one.
    backup_path: Option<String>,
    /// The setup assistant opens at the start (new installation, not yet gone through).
    show_setup: bool,
    /// The team folder named in `team.txt` next to the program (for the setup assistant).
    preset_team: Option<String>,
}

#[tauri::command]
pub async fn team_info(app: AppHandle, state: State<'_, AppState>) -> Result<TeamInfo, String> {
    let loc = settings_location(&app)?;
    let team = settings::load_team(&loc);
    let area = area_of(&state);
    let me = me_of(&state);
    let (read_only, newer_version) = match (area, root_of(&state)) {
        (Area::Team, Ok(root)) if root.is_dir() => {
            let writable = locks::writable(&root, &me);
            if writable {
                let _ = crate::changes::register_person(&root, &me.user, locks::now_ms());
            }
            let ours = app.package_info().version.to_string();
            (!writable, if writable { locks::check_version(&root, &ours, &me.user) } else { None })
        }
        _ => (false, None),
    };
    Ok(TeamInfo {
        read_only,
        newer_version,
        user_name: me_of(&state).user,
        login_name: settings::login_name(),
        team_reachable: team.as_deref().is_some_and(Path::is_dir),
        team_path: team.map(|p| p.to_string_lossy().into_owned()),
        area,
        own_shelf: settings::load_shelf(&loc).map(|p| p.to_string_lossy().into_owned()),
        backup_path: settings::load_backup(&loc).map(|p| p.to_string_lossy().into_owned()),
        show_setup: state.show_setup.load(std::sync::atomic::Ordering::SeqCst),
        preset_team: std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().and_then(settings::preset_team))
            .map(|p| p.to_string_lossy().into_owned()),
    })
}

/// The setup assistant was gone through, or (`off`) is not wanted at the start any more.
#[tauri::command]
pub async fn finish_setup(app: AppHandle, state: State<'_, AppState>, off: bool) -> Result<(), String> {
    let loc = settings_location(&app)?;
    settings::finish_setup(&loc.dir, off).map_err(|e| e.to_string())?;
    state.show_setup.store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn set_user_name(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<String, String> {
    let loc = settings_location(&app)?;
    let name = name.trim().to_string();
    settings::update(&loc.dir, |s| s.user_name = (!name.is_empty()).then(|| name.clone())).map_err(|e| e.to_string())?;
    let shown = settings::user_name(&loc.dir);
    state.me.lock().map_err(|e| e.to_string())?.user = shown.clone();
    if let Some(team) = settings::load_team(&loc).filter(|p| p.is_dir()) {
        let _ = crate::changes::register_person(&team, &shown, locks::now_ms());
    }
    Ok(shown)
}

/// Sets (or with `None` removes) the team folder. Removing it while the team area
/// is open goes back to the own shelf.
#[tauri::command]
pub async fn set_team_path(app: AppHandle, state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let loc = settings_location(&app)?;
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).map(PathBuf::from);
    if let Some(p) = path.as_ref().filter(|p| !p.is_dir()) {
        return Err(format!("Der Ordner {} ist nicht erreichbar.", p.display()));
    }
    if let Some(p) = &path {
        let _ = crate::changes::register_person(p, &me_of(&state).user, locks::now_ms());
    }
    let was_team = area_of(&state) == Area::Team;
    settings::update(&loc.dir, |s| {
        s.team_path = path.clone();
        if path.is_none() {
            s.area = None;
        }
    })
    .map_err(|e| e.to_string())?;
    if was_team {
        // Reopen: the other team folder, or the own shelf.
        let target = if path.is_some() { Area::Team } else { Area::Privat };
        open_area(&app, &state, target)?;
    }
    Ok(())
}

/// The folder of `area`, when set (and, for the team, reachable).
pub(super) fn area_path(app: &AppHandle, area: Area) -> Result<PathBuf, String> {
    let loc = settings_location(app)?;
    match area {
        Area::Privat => settings::load_shelf(&loc).ok_or_else(|| "Kein eigenes Regal gewählt".to_string()),
        Area::Team => {
            let p = settings::load_team(&loc).ok_or_else(|| "Kein Team-Ordner eingerichtet".to_string())?;
            if p.is_dir() {
                Ok(p)
            } else {
                Err(format!("Der Team-Ordner {} ist gerade nicht erreichbar (Netzwerk oder VPN?).", p.display()))
            }
        }
    }
}

fn open_area(app: &AppHandle, state: &AppState, area: Area) -> Result<PathBuf, String> {
    let path = area_path(app, area)?;
    leave_shelf(state);
    *state.area.lock().map_err(|e| e.to_string())? = area;
    if area == Area::Team {
        crate::changes::prune(&path, &me_of(state).user, &crate::changes::computer_name(), locks::now_ms());
    }
    let loc = settings_location(app)?;
    let _ = settings::update(&loc.dir, |s| s.area = (area == Area::Team).then(|| "team".to_string()));
    open_shelf(app, state, path.clone());
    Ok(path)
}

/// Opens the own shelf or the team's; returns its folder.
#[tauri::command]
pub async fn switch_area(app: AppHandle, state: State<'_, AppState>, area: Area) -> Result<String, String> {
    Ok(open_area(&app, &state, area)?.to_string_lossy().into_owned())
}

/// Makes `path` the current shelf: asset access, search index and watcher.
pub fn open_shelf(app: &AppHandle, state: &AppState, path: PathBuf) {
    allow_asset_scope(app, &path);
    if let Ok(mut root) = state.root.lock() {
        *root = Some(path.clone());
    }
    // Older shelves: the book with the Akten's document lists gets its clearer name.
    shelf::akte::rename_old_presets(&path);
    rebuild_index(state, &path);
    // The Papierkorb forgets what is older than 30 days.
    shelf::ops::purge_old_deleted(&path, locks::now_ms());
    // A backup if one is due, in the background so the app opens right away.
    backup_if_due(app);
    restart_watcher(app, path);
}
