pub mod commands;
pub mod search;
pub mod settings;
pub mod shelf;
pub mod watcher;

use commands::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            if let Some(path) = settings::load(&dir).shelf_path {
                commands::allow_asset_scope(app.handle(), &path);
                *app.state::<AppState>().root.lock().unwrap() = Some(path.clone());
                commands::rebuild_index(&app.state::<AppState>(), &path);
                commands::restart_watcher(app.handle(), path);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_shelf_path,
            commands::set_shelf_path,
            commands::scan_shelf,
            commands::load_book,
            commands::create_book,
            commands::update_book,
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
            commands::import_pdf,
            commands::import_pdf_bytes,
            commands::search,
            commands::store_pdf_text,
            commands::pdfs_missing_text,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
