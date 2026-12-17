mod database;
mod discovery;

use std::sync::Mutex;

use database::{ActivityRecord, Database, SpeedTestRecord};
use discovery::NetworkSnapshot;
use tauri::{Manager, State};

pub struct AppState(pub Mutex<Database>);

#[tauri::command]
fn get_network_snapshot(state: State<'_, AppState>) -> Result<NetworkSnapshot, String> {
    let mut db = state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?;
    let snapshot = discovery::read_local_snapshot()?;
    db.record_scan(&snapshot)
        .map_err(|error| format!("Could not save local scan: {error}"))?;
    Ok(db
        .attach_device_history(snapshot)
        .map_err(|error| format!("Could not read device history: {error}"))?)
}

#[tauri::command]
async fn scan_local_network(state: State<'_, AppState>) -> Result<NetworkSnapshot, String> {
    let snapshot = tauri::async_runtime::spawn_blocking(discovery::scan_local_network)
        .await
        .map_err(|error| format!("Local network scan failed: {error}"))??;
    let mut db = state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?;
    db.record_scan(&snapshot)
        .map_err(|error| format!("Could not save local scan: {error}"))?;
    db.attach_device_history(snapshot)
        .map_err(|error| format!("Could not read device history: {error}"))
}

#[tauri::command]
fn ping_host(target: String) -> Result<String, String> {
    discovery::ping_host(&target)
}

#[tauri::command]
fn rename_device(
    ip: String,
    custom_name: Option<String>,
    trusted: bool,
    notes: Option<String>,
    category: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if ip.parse::<std::net::IpAddr>().is_err() {
        return Err("Invalid device address".into());
    }
    let db = state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?;
    db.update_device(
        &ip,
        custom_name.as_deref(),
        trusted,
        notes.as_deref(),
        category.as_deref(),
    )
    .map_err(|error| format!("Could not update device: {error}"))
}

#[tauri::command]
fn get_preferences(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, String>, String> {
    state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?
        .get_preferences()
        .map_err(|error| format!("Could not read local preferences: {error}"))
}

#[tauri::command]
fn save_preference(key: String, value: String, state: State<'_, AppState>) -> Result<(), String> {
    if !matches!(key.as_str(), "theme" | "language") {
        return Err("Unsupported preference key".into());
    }
    if key == "theme" && !matches!(value.as_str(), "system" | "light" | "dark") {
        return Err("Unsupported theme".into());
    }
    if key == "language" && !matches!(value.as_str(), "en" | "ar") {
        return Err("Unsupported language".into());
    }
    state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?
        .save_preference(&key, &value)
        .map_err(|error| format!("Could not save preference: {error}"))
}

#[tauri::command]
fn get_speed_history(state: State<'_, AppState>) -> Result<Vec<SpeedTestRecord>, String> {
    state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?
        .list_speed_tests(24)
        .map_err(|error| format!("Could not read speed test history: {error}"))
}

#[tauri::command]
fn save_speed_test(record: SpeedTestRecord, state: State<'_, AppState>) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?
        .record_speed_test(&record)
        .map_err(|error| format!("Could not save speed test: {error}"))
}

#[tauri::command]
fn get_activity(state: State<'_, AppState>) -> Result<Vec<ActivityRecord>, String> {
    state
        .0
        .lock()
        .map_err(|_| "Local database is unavailable".to_string())?
        .list_activity(200)
        .map_err(|error| format!("Could not read activity log: {error}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let database = Database::open(data_dir.join("netscope.sqlite"))?;
            app.manage(AppState(Mutex::new(database)));
            let show =
                tauri::menu::MenuItem::with_id(app, "show", "Open NetScope", true, None::<&str>)?;
            let quit =
                tauri::menu::MenuItem::with_id(app, "quit", "Quit NetScope", true, None::<&str>)?;
            let menu = tauri::menu::Menu::with_items(app, &[&show, &quit])?;
            let _tray = tauri::tray::TrayIconBuilder::new()
                .icon(
                    app.default_window_icon()
                        .expect("NetScope app icon is configured")
                        .clone(),
                )
                .tooltip("NetScope")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_network_snapshot,
            scan_local_network,
            ping_host,
            rename_device,
            get_preferences,
            save_preference,
            get_speed_history,
            save_speed_test,
            get_activity
        ])
        .run(tauri::generate_context!())
        .expect("error while running NetScope");
}
