//! Tray icon and closing to the tray.

use super::*;

/// Whether closing keeps Folio running in the notification area.
#[tauri::command]
pub async fn tray_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(state.tray.load(std::sync::atomic::Ordering::SeqCst))
}

/// Switches running on in the notification area on or off (icon included).
#[tauri::command]
pub async fn set_tray(app: AppHandle, state: State<'_, AppState>, on: bool) -> Result<(), String> {
    // The icon first: without it, a hidden Folio could not be opened again.
    crate::background::set_tray_icon(&app, on).map_err(|e| format!("Kein Symbol im Infobereich möglich: {e}"))?;
    settings::set_tray(&settings_location(&app)?.dir, on).map_err(|e| e.to_string())?;
    state.tray.store(on, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Asked by the window when it is closed: true = it only hides (Folio keeps running).
#[tauri::command]
pub async fn close_to_tray(state: State<'_, AppState>) -> Result<bool, String> {
    use std::sync::atomic::Ordering::SeqCst;
    Ok(crate::background::closes_to_tray(state.tray.load(SeqCst), state.quitting.load(SeqCst)))
}

/// "Beenden" from the tray is called off: saving needed an answer first.
#[tauri::command]
pub async fn cancel_quit(state: State<'_, AppState>) -> Result<(), String> {
    state.quitting.store(false, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Whether Folio runs as the portable version (it then leaves nothing on the computer).
#[tauri::command]
pub async fn is_portable(app: AppHandle) -> Result<bool, String> {
    Ok(settings_location(&app)?.portable)
}
