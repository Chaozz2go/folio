pub mod activity;
pub mod background;
pub mod backup;
pub mod changes;
pub mod comments;
pub mod commands;
pub mod done;
pub mod history;
pub mod lesekopie;
pub mod locks;
pub mod notes_import;
pub mod search;
pub mod settings;
pub mod tags;
pub mod tasks;
pub mod textcache;
pub mod shelf;
pub mod stamp;
pub mod templates;
pub mod watcher;

use commands::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // A second start brings the open window forward (not the autostart at login).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|a| a == background::AUTOSTART_ARG) {
                background::show_main(app);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![background::AUTOSTART_ARG]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|app| {
            let loc = commands::settings_location(app.handle())?;
            let state = app.state::<AppState>();
            if let Ok(mut me) = state.me.lock() {
                me.user = settings::user_name(&loc.dir);
            }
            let mut shelf = settings::load_shelf(&loc);
            // The assistant opens at the start of a new installation (until gone through or turned off).
            state
                .show_setup
                .store(settings::setup_wanted(&loc.dir, shelf.is_some()), std::sync::atomic::Ordering::SeqCst);
            // Back in the team area when it was open last and the network drive is there.
            let stored = settings::load(&loc.dir);
            let team = settings::load_team(&loc).filter(|p| p.is_dir());
            let start_team = settings::Area::parse(stored.area.as_deref()) == settings::Area::Team && team.is_some();
            if let (true, Ok(mut area)) = (start_team, state.area.lock()) {
                *area = settings::Area::Team;
            }
            if shelf.is_none() {
                // Folio starts right away with its own shelf: next to a portable exe, else in
                // the documents ("Dokumente\\Folio\\Bücherregal"). The assistant can change it.
                let own = if loc.portable {
                    Some(loc.dir.join(settings::PORTABLE_SHELF))
                } else {
                    app.path().document_dir().ok().map(|d| d.join("Folio").join(settings::PORTABLE_SHELF))
                };
                if let Some(own) = own.filter(|own| std::fs::create_dir_all(own).is_ok() && settings::save_shelf(&loc, own).is_ok()) {
                    shelf = Some(own);
                }
            }
            // A new own shelf gets the standard Regal and the introduction book (once).
            if let Some(Err(e)) = shelf.as_deref().map(shelf::guide::prepare_shelf) {
                eprintln!("Regal nicht eingerichtet: {e}");
            }
            // The window is created here (not from the config) so a portable app can keep the
            // webview's own data (cache) next to the exe instead of in the user profile.
            let mut window =
                tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?;
            if loc.portable {
                window = window.data_directory(loc.dir.join(".buchapp-webview"));
            }
            // Folio in the notification area: started at login it waits there. Only with an
            // icon there: without one, a hidden Folio could not be opened again.
            let tray = settings::tray_on(&loc.dir)
                && background::set_tray_icon(app.handle(), true).inspect_err(|e| eprintln!("Kein Symbol im Infobereich: {e}")).is_ok();
            state.tray.store(tray, std::sync::atomic::Ordering::SeqCst);
            let args: Vec<String> = std::env::args().collect();
            if background::starts_hidden(&args, tray) {
                window = window.visible(false);
            }
            window.build()?;
            // Started hidden at login: say once where Folio is.
            if background::starts_hidden(&args, tray) {
                background::tell_once(app.handle());
            }
            // Backups on schedule while Folio runs (not only when it starts).
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(10 * 60));
                commands::backup_if_due(&handle);
            });
            let shelf = if start_team { team } else { shelf };
            if let Some(path) = shelf {
                commands::open_shelf(app.handle(), &app.state::<AppState>(), path);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing gives this program's edit locks up, so nobody has to wait for them.
            if let tauri::WindowEvent::Destroyed = event {
                commands::leave_shelf(&window.state::<AppState>());
            }
            // With the tray on, closing only hides the window; "Beenden" ends Folio.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                use std::sync::atomic::Ordering::SeqCst;
                if background::closes_to_tray(state.tray.load(SeqCst), state.quitting.load(SeqCst)) {
                    api.prevent_close();
                    let _ = window.hide();
                    background::tell_once(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::team_info,
            commands::tray_enabled,
            commands::set_tray,
            commands::close_to_tray,
            commands::cancel_quit,
            commands::is_portable,
            commands::list_comments,
            commands::add_comment,
            commands::stamp_info,
            commands::stamp_original,
            commands::save_stamped,
            commands::remove_stamp,
            commands::resolve_comment,
            commands::delete_comment,
            commands::comment_counts,
            commands::team_changes,
            commands::team_members,
            commands::my_tasks,
            commands::my_mentions,
            commands::complete_task,
            commands::add_task,
            commands::finish_mention,
            commands::done_tasks,
            commands::note_done_line,
            commands::reopen_done,
            commands::forget_done,
            commands::create_incident_book,
            commands::create_logbook,
            commands::create_hefte,
            commands::import_heft,
            commands::import_heft_bytes,
            commands::heft_covers,
            commands::save_heft_cover,
            commands::add_server,
            commands::append_log,
            commands::plan_maintenance,
            commands::logbook_overview,
            commands::create_incident,
            commands::list_incidents,
            commands::incident_checklist,
            commands::append_timeline,
            commands::set_user_name,
            commands::set_team_path,
            commands::switch_area,
            commands::lock_page,
            commands::break_lock,
            commands::refresh_lock,
            commands::unlock_page,
            commands::page_locks,
            commands::scan_area,
            commands::load_book_in,
            commands::move_book_to_area,
            commands::move_page_to_area,
            commands::get_shelf_path,
            commands::set_shelf_path,
            commands::scan_shelf,
            commands::load_book,
            commands::create_book,
            commands::import_notes,
            commands::update_book,
            commands::set_book_style,
            commands::set_favorite,
            commands::set_book_backup,
            commands::set_book_locked,
            commands::akte_loose_count,
            commands::create_guide_book,
            commands::create_sample_book,
            commands::restore_deleted,
            commands::quick_note,
            commands::move_page_to_book,
            commands::list_deleted,
            commands::purge_deleted,
            commands::empty_deleted,
            commands::set_bookmark,
            commands::set_cover,
            commands::remove_cover,
            commands::create_chapter,
            commands::create_page,
            commands::rename_entry,
            commands::reorder_chapters,
            commands::move_page,
            commands::delete_entry,
            commands::read_page,
            commands::write_page,
            commands::save_image,
            commands::import_image,
            commands::save_file,
            commands::import_file,
            commands::open_attachment,
            commands::attachment_info,
            commands::import_pdf,
            commands::import_pdf_bytes,
            commands::search,
            commands::list_tags,
            commands::link_targets,
            commands::set_regal,
            commands::rename_regal,
            commands::list_regale,
            commands::create_regal,
            commands::remove_regal,
            commands::migrate_regale,
            commands::shelve_loose,
            commands::resolve_link,
            commands::backlinks,
            commands::store_pdf_text,
            commands::pdfs_missing_text,
            commands::backup_now,
            commands::export_lesekopie,
            commands::open_lesekopie,
            commands::restore_backup,
            commands::list_backup_books,
            commands::open_backup_book,
            commands::activity_log,
            commands::backup_info,
            commands::set_backup_schedule,
            commands::shelf_folder_suggestion,
            commands::finish_setup,
            commands::set_backup_path,
            commands::open_backups,
            commands::list_doc_lists,
            commands::create_akte,
            commands::akte_view,
            commands::set_akte_list,
            commands::akte_adoptable,
            commands::akte_adopt,
            commands::akte_assign,
            commands::akte_unassign,
            commands::create_example_list,
            commands::set_doc_list,
            commands::list_runbooks,
            commands::set_runbook,
            commands::mark_runbook_checked,
            commands::review_pages,
            commands::set_review,
            commands::mark_reviewed,
            commands::list_templates,
            commands::read_template,
            commands::save_template,
            commands::delete_template,
            commands::rename_template,
            commands::list_versions,
            commands::read_version,
            commands::last_edit,
            commands::restore_version,
            commands::save_export,
            commands::save_print,
            commands::akte_import,
            commands::read_word_file,
            commands::import_files,
            commands::import_file_bytes,
            commands::open_page_file,
            commands::reveal_shelf_item,
            commands::page_file_info,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
