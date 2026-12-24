mod sqlite_tx;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(sqlite_tx::SqliteTxState::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            sqlite_tx::sql_tx_begin,
            sqlite_tx::sql_tx_execute,
            sqlite_tx::sql_tx_select,
            sqlite_tx::sql_tx_commit,
            sqlite_tx::sql_tx_rollback,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
