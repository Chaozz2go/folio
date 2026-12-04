//! Folio in the background: in the notification area (tray), started with Windows,
//! one program at a time.

use std::sync::atomic::Ordering;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::AppState;

/// The argument Windows starts Folio with at login (see the autostart plugin).
pub const AUTOSTART_ARG: &str = "--autostart";
const TRAY_ID: &str = "folio";
/// Sent to the window for a quick note from the tray menu.
pub const QUICK_NOTE_EVENT: &str = "folio-quick-note";

/// Started at login with the tray on: Folio waits in the notification area.
pub fn starts_hidden(args: &[String], tray: bool) -> bool {
    tray && args.iter().any(|a| a == AUTOSTART_ARG)
}

/// Whether closing the window only hides it (Folio keeps running in the tray).
pub fn closes_to_tray(tray: bool, quitting: bool) -> bool {
    tray && !quitting
}

/// Brings the window to the front (also from the tray or a second start).
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Ends Folio for real: the window closes as usual (open pages are saved first).
pub fn quit(app: &AppHandle) {
    app.state::<AppState>().quitting.store(true, Ordering::SeqCst);
    match app.get_webview_window("main") {
        Some(w) => {
            // Visible, in case saving needs an answer.
            show_main(app);
            let _ = w.close();
        }
        None => app.exit(0),
    }
}

/// The first time the window goes to the notification area, Windows says where Folio is
/// (new icons may wait behind the arrow ^ next to the clock).
pub fn tell_once(app: &AppHandle) {
    use tauri_plugin_notification::NotificationExt;
    let Ok(loc) = crate::commands::settings_location(app) else { return };
    if crate::settings::load(&loc.dir).tray_told == Some(true) {
        return;
    }
    let shown = app
        .notification()
        .builder()
        .title("Folio läuft im Hintergrund weiter")
        .body("Das Symbol unten rechts neben der Uhr öffnet Folio wieder (eventuell hinter dem Pfeil ^). Beenden über sein Menü; abschaltbar unter Einstellungen → Allgemein.")
        .show();
    // Only once it was shown (otherwise next time again).
    if shown.is_ok() {
        let _ = crate::settings::update(&loc.dir, |s| s.tray_told = Some(true));
    }
}

/// Shows or removes the icon in the notification area.
pub fn set_tray_icon(app: &AppHandle, on: bool) -> tauri::Result<()> {
    if !on {
        let _ = app.remove_tray_by_id(TRAY_ID);
        return Ok(());
    }
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(());
    }
    let open = MenuItem::with_id(app, "open", "Folio öffnen", true, None::<&str>)?;
    let note = MenuItem::with_id(app, "note", "Schnellnotiz", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Beenden", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &note, &line, &quit_item])?;
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Folio")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "note" => {
                show_main(app);
                let _ = app.emit(QUICK_NOTE_EVENT, ());
            }
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_hidden_only_at_login_and_with_the_tray_on() {
        let login = vec!["folio.exe".to_string(), AUTOSTART_ARG.to_string()];
        let by_hand = vec!["folio.exe".to_string()];
        assert!(starts_hidden(&login, true));
        assert!(!starts_hidden(&login, false), "without the tray nobody could open it again");
        assert!(!starts_hidden(&by_hand, true));
    }

    #[test]
    fn closing_hides_while_the_tray_is_on_unless_quitting() {
        assert!(closes_to_tray(true, false));
        assert!(!closes_to_tray(true, true));
        assert!(!closes_to_tray(false, false));
    }

    #[test]
    fn the_tray_setting_is_kept() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(crate::settings::tray_on(tmp.path()), "on unless switched off");
        crate::settings::set_tray(tmp.path(), false).unwrap();
        assert!(!crate::settings::tray_on(tmp.path()));
        crate::settings::set_tray(tmp.path(), true).unwrap();
        assert!(crate::settings::tray_on(tmp.path()));
    }
}
