mod sqlite_tx;

use tauri::{webview::PageLoadEvent, Manager, RunEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(sqlite_tx::SqliteTxState::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), PageLoadEvent::Started) {
                if let Some(state) = webview.app_handle().try_state::<sqlite_tx::SqliteTxState>() {
                    let _ = tauri::async_runtime::block_on(
                        sqlite_tx::rollback_transactions_for_webview(&state, webview.label()),
                    );
                }
            }
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                if let Some(state) = window.app_handle().try_state::<sqlite_tx::SqliteTxState>() {
                    let _ = tauri::async_runtime::block_on(
                        sqlite_tx::rollback_transactions_for_window(&state, window.label()),
                    );
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            sqlite_tx::sql_tx_begin,
            sqlite_tx::sql_tx_execute,
            sqlite_tx::sql_tx_select,
            sqlite_tx::sql_tx_commit,
            sqlite_tx::sql_tx_rollback,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<sqlite_tx::SqliteTxState>() {
                    let _ = tauri::async_runtime::block_on(
                        sqlite_tx::rollback_all_transactions(&state),
                    );
                }
            }
        });
}
