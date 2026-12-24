use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

use indexmap::IndexMap;
use serde::Serialize;
use serde_json::Value as JsonValue;
use sqlx::{
    pool::PoolConnection,
    sqlite::{SqliteArguments, SqliteValueRef},
    AssertSqlSafe, Column, Executor, Pool, Row, Sqlite, TypeInfo, Value, ValueRef,
};
use tauri::State;
use tauri_plugin_sql::{DbInstances, DbPool};
use tokio::sync::Mutex;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqlExecuteResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

pub struct SqliteTxState {
    next_id: AtomicU64,
    connections: Mutex<HashMap<u64, PoolConnection<Sqlite>>>,
}

impl SqliteTxState {
    pub fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            connections: Mutex::new(HashMap::new()),
        }
    }
}

impl Default for SqliteTxState {
    fn default() -> Self {
        Self::new()
    }
}

async fn get_sqlite_pool(db_instances: &DbInstances, db: &str) -> Result<Pool<Sqlite>, String> {
    let instances = db_instances.0.read().await;
    let pool = instances
        .get(db)
        .ok_or_else(|| format!("database {db} not loaded"))?;

    match pool {
        DbPool::Sqlite(sqlite_pool) => Ok(sqlite_pool.clone()),
    }
}

fn bind_json_values<'q>(
    mut query: sqlx::query::Query<'q, Sqlite, SqliteArguments>,
    values: Vec<JsonValue>,
) -> Result<sqlx::query::Query<'q, Sqlite, SqliteArguments>, String> {
    for value in values {
        query = match value {
            JsonValue::Null => query.bind(Option::<String>::None),
            JsonValue::String(s) => query.bind(s),
            JsonValue::Bool(b) => query.bind(if b { 1_i64 } else { 0_i64 }),
            JsonValue::Number(n) => {
                if let Some(i) = n.as_i64() {
                    query.bind(i)
                } else if let Some(u) = n.as_u64() {
                    if let Ok(i) = i64::try_from(u) {
                        query.bind(i)
                    } else if let Some(f) = n.as_f64() {
                        query.bind(f)
                    } else {
                        return Err(format!("Unsupported SQL numeric parameter: {n}"));
                    }
                } else if let Some(f) = n.as_f64() {
                    query.bind(f)
                } else {
                    return Err(format!("Unsupported SQL numeric parameter: {n}"));
                }
            }
            JsonValue::Array(items) => {
                let mut bytes = Vec::with_capacity(items.len());
                for item in items {
                    let byte = item
                        .as_u64()
                        .and_then(|v| u8::try_from(v).ok())
                        .ok_or_else(|| {
                            "SQL array parameter must contain only byte values (0..=255)".to_string()
                        })?;
                    bytes.push(byte);
                }
                query.bind(bytes)
            }
            JsonValue::Object(_) => {
                return Err("Unsupported SQL object parameter".to_string());
            }
        };
    }

    Ok(query)
}

fn decode_sqlite_value(value: SqliteValueRef<'_>) -> Result<JsonValue, String> {
    if value.is_null() {
        return Ok(JsonValue::Null);
    }

    let type_name = value.type_info().name().to_owned();
    let owned = value.to_owned();

    let decoded = match type_name.as_str() {
        "NULL" => JsonValue::Null,
        "TEXT" => owned
            .try_decode::<String>()
            .map(JsonValue::String)
            .map_err(|err| err.to_string())?,
        "INTEGER" | "NUMERIC" => {
            if let Ok(int_val) = owned.try_decode::<i64>() {
                JsonValue::Number(int_val.into())
            } else if let Ok(float_val) = owned.try_decode::<f64>() {
                JsonValue::from(float_val)
            } else {
                return Err(format!("Failed to decode SQLite {type_name} column"));
            }
        }
        "REAL" => owned
            .try_decode::<f64>()
            .map(JsonValue::from)
            .map_err(|err| err.to_string())?,
        "BOOLEAN" => owned
            .try_decode::<bool>()
            .map(JsonValue::Bool)
            .map_err(|err| err.to_string())?,
        "BLOB" => owned
            .try_decode::<Vec<u8>>()
            .map(|bytes| {
                JsonValue::Array(bytes.into_iter().map(|b| JsonValue::Number(b.into())).collect())
            })
            .map_err(|err| err.to_string())?,
        other => return Err(format!("Unsupported SQLite column datatype: {other}")),
    };

    Ok(decoded)
}

pub async fn begin_transaction(
    pool: &Pool<Sqlite>,
    tx_state: &SqliteTxState,
) -> Result<u64, String> {
    let mut conn = pool.acquire().await.map_err(|err| err.to_string())?;
    (&mut *conn)
        .execute("PRAGMA foreign_keys = ON")
        .await
        .map_err(|err| err.to_string())?;
    (&mut *conn)
        .execute("BEGIN IMMEDIATE")
        .await
        .map_err(|err| err.to_string())?;

    let tx_id = tx_state.next_id.fetch_add(1, Ordering::Relaxed);
    tx_state.connections.lock().await.insert(tx_id, conn);
    Ok(tx_id)
}

pub async fn execute_in_transaction(
    tx_state: &SqliteTxState,
    tx_id: u64,
    query: String,
    values: Vec<JsonValue>,
) -> Result<SqlExecuteResult, String> {
    let mut connections = tx_state.connections.lock().await;
    let conn = connections
        .get_mut(&tx_id)
        .ok_or_else(|| format!("Transaction {tx_id} not found or already closed"))?;

    let sql_query = bind_json_values(sqlx::query(AssertSqlSafe(query)), values)?;
    let result = (&mut **conn)
        .execute(sql_query)
        .await
        .map_err(|err| err.to_string())?;

    Ok(SqlExecuteResult {
        rows_affected: result.rows_affected(),
        last_insert_id: result.last_insert_rowid(),
    })
}

pub async fn select_in_transaction(
    tx_state: &SqliteTxState,
    tx_id: u64,
    query: String,
    values: Vec<JsonValue>,
) -> Result<Vec<IndexMap<String, JsonValue>>, String> {
    let mut connections = tx_state.connections.lock().await;
    let conn = connections
        .get_mut(&tx_id)
        .ok_or_else(|| format!("Transaction {tx_id} not found or already closed"))?;

    let sql_query = bind_json_values(sqlx::query(AssertSqlSafe(query)), values)?;
    let rows = (&mut **conn)
        .fetch_all(sql_query)
        .await
        .map_err(|err| err.to_string())?;

    let mut decoded_rows = Vec::with_capacity(rows.len());
    for row in rows {
        let mut decoded = IndexMap::with_capacity(row.columns().len());
        for (index, column) in row.columns().iter().enumerate() {
            let raw = row.try_get_raw(index).map_err(|err| err.to_string())?;
            let value = decode_sqlite_value(raw)?;
            decoded.insert(column.name().to_string(), value);
        }
        decoded_rows.push(decoded);
    }

    Ok(decoded_rows)
}

pub async fn commit_transaction(tx_state: &SqliteTxState, tx_id: u64) -> Result<(), String> {
    let mut conn = {
        let mut connections = tx_state.connections.lock().await;
        connections
            .remove(&tx_id)
            .ok_or_else(|| format!("Transaction {tx_id} not found or already closed"))?
    };

    if let Err(commit_err) = (&mut *conn).execute("COMMIT").await {
        let _ = (&mut *conn).execute("ROLLBACK").await;
        return Err(commit_err.to_string());
    }

    Ok(())
}

pub async fn rollback_transaction(tx_state: &SqliteTxState, tx_id: u64) -> Result<(), String> {
    let mut conn = {
        let mut connections = tx_state.connections.lock().await;
        connections
            .remove(&tx_id)
            .ok_or_else(|| format!("Transaction {tx_id} not found or already closed"))?
    };

    (&mut *conn)
        .execute("ROLLBACK")
        .await
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn sql_tx_begin(
    db_instances: State<'_, DbInstances>,
    tx_state: State<'_, SqliteTxState>,
    db: String,
) -> Result<u64, String> {
    let pool = get_sqlite_pool(&db_instances, &db).await?;
    begin_transaction(&pool, &tx_state).await
}

#[tauri::command]
pub async fn sql_tx_execute(
    tx_state: State<'_, SqliteTxState>,
    tx_id: u64,
    query: String,
    values: Vec<JsonValue>,
) -> Result<SqlExecuteResult, String> {
    execute_in_transaction(&tx_state, tx_id, query, values).await
}

#[tauri::command]
pub async fn sql_tx_select(
    tx_state: State<'_, SqliteTxState>,
    tx_id: u64,
    query: String,
    values: Vec<JsonValue>,
) -> Result<Vec<IndexMap<String, JsonValue>>, String> {
    select_in_transaction(&tx_state, tx_id, query, values).await
}

#[tauri::command]
pub async fn sql_tx_commit(tx_state: State<'_, SqliteTxState>, tx_id: u64) -> Result<(), String> {
    commit_transaction(&tx_state, tx_id).await
}

#[tauri::command]
pub async fn sql_tx_rollback(
    tx_state: State<'_, SqliteTxState>,
    tx_id: u64,
) -> Result<(), String> {
    rollback_transaction(&tx_state, tx_id).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::path::PathBuf;
    use std::str::FromStr;

    struct TempDbFile {
        path: PathBuf,
    }

    impl TempDbFile {
        fn new(name: &str) -> Self {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "analisador-financeiro-tx-test-{name}-{}-{unique}.db",
                std::process::id()
            ));
            Self { path }
        }

        async fn pool(&self, max_connections: u32) -> Pool<Sqlite> {
            let url = format!("sqlite:{}", self.path.display());
            let options = SqliteConnectOptions::from_str(&url)
                .unwrap()
                .create_if_missing(true)
                .foreign_keys(true);
            SqlitePoolOptions::new()
                .max_connections(max_connections)
                .connect_with(options)
                .await
                .unwrap()
        }
    }

    impl Drop for TempDbFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
            let _ = std::fs::remove_file(format!("{}-wal", self.path.display()));
            let _ = std::fs::remove_file(format!("{}-shm", self.path.display()));
        }
    }

    #[test]
    fn commit_persists_writes_atomically_and_releases_connection() {
        tauri::async_runtime::block_on(async {
            let tmp = TempDbFile::new("commit");
            let pool = tmp.pool(2).await;
            let state = SqliteTxState::new();

            pool.execute("CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)")
                .await
                .unwrap();

            let tx_id = begin_transaction(&pool, &state).await.unwrap();
            let first = execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO items (name) VALUES ($1)".to_string(),
                vec![json!("Mercado")],
            )
            .await
            .unwrap();
            assert_eq!(first.rows_affected, 1);
            assert_eq!(first.last_insert_id, 1);

            let second = execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO items (name) VALUES ($1)".to_string(),
                vec![json!("Farmácia")],
            )
            .await
            .unwrap();
            assert_eq!(second.rows_affected, 1);
            assert_eq!(second.last_insert_id, 2);

            // While uncommitted, another connection from the 2-connection pool does not see the writes.
            let outside_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM items")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(outside_count, 0);

            commit_transaction(&state, tx_id).await.unwrap();

            // Connection map is empty after commit.
            assert!(state.connections.lock().await.is_empty());

            // Both rows are now visible from the pool.
            let rows: Vec<(i64, String)> =
                sqlx::query_as("SELECT id, name FROM items ORDER BY id ASC")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(
                rows,
                vec![(1, "Mercado".to_string()), (2, "Farmácia".to_string())]
            );

            pool.close().await;
        });
    }

    #[test]
    fn rollback_discards_writes_and_releases_connection() {
        tauri::async_runtime::block_on(async {
            let tmp = TempDbFile::new("rollback");
            let pool = tmp.pool(2).await;
            let state = SqliteTxState::new();

            pool.execute("CREATE TABLE accounts (id TEXT PRIMARY KEY, balance_cents INTEGER NOT NULL)")
                .await
                .unwrap();

            let tx_id = begin_transaction(&pool, &state).await.unwrap();
            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO accounts (id, balance_cents) VALUES ($1, $2)".to_string(),
                vec![json!("acc-1"), json!(50_000)],
            )
            .await
            .unwrap();

            let in_tx_rows = select_in_transaction(
                &state,
                tx_id,
                "SELECT id, balance_cents FROM accounts".to_string(),
                vec![],
            )
            .await
            .unwrap();
            assert_eq!(in_tx_rows.len(), 1);

            rollback_transaction(&state, tx_id).await.unwrap();
            assert!(state.connections.lock().await.is_empty());

            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM accounts")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(count, 0);

            // Subsequent operation on closed tx_id returns error cleanly.
            let after_close = execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO accounts (id, balance_cents) VALUES ($1, $2)".to_string(),
                vec![json!("acc-2"), json!(100)],
            )
            .await;
            assert!(after_close.is_err());

            pool.close().await;
        });
    }

    #[test]
    fn multiple_executes_and_selects_stay_pinned_to_same_connection_with_multi_conn_pool() {
        tauri::async_runtime::block_on(async {
            let tmp = TempDbFile::new("pinned-connection");
            let pool = tmp.pool(2).await;
            let state = SqliteTxState::new();

            let tx_id = begin_transaction(&pool, &state).await.unwrap();

            // TEMP tables in SQLite are strictly connection-scoped: creating one and querying it
            // across multiple execute/select calls proves every call runs on the exact same pinned connection.
            execute_in_transaction(
                &state,
                tx_id,
                "CREATE TEMP TABLE tx_pin_check (step INTEGER NOT NULL, label TEXT NOT NULL)"
                    .to_string(),
                vec![],
            )
            .await
            .unwrap();

            // Interleave a query on the second pool connection to ensure pool activity doesn't swap our connection.
            let ping: i64 = sqlx::query_scalar("SELECT 1").fetch_one(&pool).await.unwrap();
            assert_eq!(ping, 1);

            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO tx_pin_check (step, label) VALUES ($1, $2)".to_string(),
                vec![json!(1), json!("first")],
            )
            .await
            .unwrap();

            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO tx_pin_check (step, label) VALUES ($1, $2)".to_string(),
                vec![json!(2), json!("second")],
            )
            .await
            .unwrap();

            let rows = select_in_transaction(
                &state,
                tx_id,
                "SELECT step, label FROM tx_pin_check ORDER BY step ASC".to_string(),
                vec![],
            )
            .await
            .unwrap();

            assert_eq!(rows.len(), 2);
            assert_eq!(rows[0].get("step"), Some(&json!(1)));
            assert_eq!(rows[0].get("label"), Some(&json!("first")));
            assert_eq!(rows[1].get("step"), Some(&json!(2)));
            assert_eq!(rows[1].get("label"), Some(&json!("second")));

            commit_transaction(&state, tx_id).await.unwrap();
            assert!(state.connections.lock().await.is_empty());

            pool.close().await;
        });
    }

    #[test]
    fn decodes_all_sqlite_types_and_preserves_constraint_error_messages() {
        tauri::async_runtime::block_on(async {
            let tmp = TempDbFile::new("types-and-constraints");
            let pool = tmp.pool(2).await;
            let state = SqliteTxState::new();

            pool.execute(
                "CREATE TABLE parents (
                    id TEXT PRIMARY KEY,
                    code TEXT NOT NULL UNIQUE
                )",
            )
            .await
            .unwrap();

            pool.execute(
                "CREATE TABLE samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    parent_id TEXT NOT NULL REFERENCES parents(id),
                    nullable_col TEXT,
                    int_col INTEGER NOT NULL,
                    real_col REAL NOT NULL,
                    text_col TEXT NOT NULL,
                    bool_col INTEGER NOT NULL,
                    blob_col BLOB NOT NULL
                )",
            )
            .await
            .unwrap();

            let tx_id = begin_transaction(&pool, &state).await.unwrap();

            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO parents (id, code) VALUES ($1, $2)".to_string(),
                vec![json!("p-1"), json!("UNIQUE-CODE")],
            )
            .await
            .unwrap();

            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO samples (parent_id, nullable_col, int_col, real_col, text_col, bool_col, blob_col)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)"
                    .to_string(),
                vec![
                    json!("p-1"),
                    JsonValue::Null,
                    json!(-123456),
                    json!(42.75),
                    json!("Alimentação"),
                    json!(true),
                    json!([0, 127, 255]),
                ],
            )
            .await
            .unwrap();

            let rows = select_in_transaction(
                &state,
                tx_id,
                "SELECT nullable_col, int_col, real_col, text_col, bool_col, blob_col FROM samples"
                    .to_string(),
                vec![],
            )
            .await
            .unwrap();

            assert_eq!(rows.len(), 1);
            let row = &rows[0];
            // Column order is preserved by IndexMap.
            let keys: Vec<&str> = row.keys().map(String::as_str).collect();
            assert_eq!(
                keys,
                vec![
                    "nullable_col",
                    "int_col",
                    "real_col",
                    "text_col",
                    "bool_col",
                    "blob_col"
                ]
            );
            assert_eq!(row.get("nullable_col"), Some(&JsonValue::Null));
            assert_eq!(row.get("int_col"), Some(&json!(-123456)));
            assert_eq!(row.get("real_col"), Some(&json!(42.75)));
            assert_eq!(row.get("text_col"), Some(&json!("Alimentação")));
            assert_eq!(row.get("bool_col"), Some(&json!(1)));
            assert_eq!(row.get("blob_col"), Some(&json!([0, 127, 255])));

            // UNIQUE constraint error preserves SQLite message for isUniqueConstraintError.
            let unique_err = execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO parents (id, code) VALUES ($1, $2)".to_string(),
                vec![json!("p-2"), json!("UNIQUE-CODE")],
            )
            .await
            .unwrap_err();
            assert!(
                unique_err.contains("UNIQUE constraint failed: parents.code"),
                "unexpected unique error: {unique_err}"
            );

            // FOREIGN KEY constraint error preserves SQLite message for isForeignKeyConstraintError.
            let fk_err = execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO samples (parent_id, nullable_col, int_col, real_col, text_col, bool_col, blob_col)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)"
                    .to_string(),
                vec![
                    json!("missing-parent"),
                    JsonValue::Null,
                    json!(1),
                    json!(1.5),
                    json!("x"),
                    json!(false),
                    json!([1]),
                ],
            )
            .await
            .unwrap_err();
            assert!(
                fk_err.contains("FOREIGN KEY constraint failed"),
                "unexpected FK error: {fk_err}"
            );

            rollback_transaction(&state, tx_id).await.unwrap();
            assert!(state.connections.lock().await.is_empty());

            pool.close().await;
        });
    }

    #[test]
    fn commit_failure_still_removes_connection_and_rolls_back_cleanly() {
        tauri::async_runtime::block_on(async {
            let tmp = TempDbFile::new("commit-failure");
            let pool = tmp.pool(1).await;
            let state = SqliteTxState::new();

            pool.execute("CREATE TABLE parents (id TEXT PRIMARY KEY)")
                .await
                .unwrap();
            pool.execute(
                "CREATE TABLE children (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT NOT NULL REFERENCES parents(id) DEFERRABLE INITIALLY DEFERRED
                )",
            )
            .await
            .unwrap();

            let tx_id = begin_transaction(&pool, &state).await.unwrap();
            // Deferred FK violation only triggers on COMMIT.
            execute_in_transaction(
                &state,
                tx_id,
                "INSERT INTO children (id, parent_id) VALUES ($1, $2)".to_string(),
                vec![json!("c-1"), json!("nonexistent")],
            )
            .await
            .unwrap();

            let commit_err = commit_transaction(&state, tx_id).await.unwrap_err();
            assert!(
                commit_err.contains("FOREIGN KEY constraint failed"),
                "unexpected commit error: {commit_err}"
            );

            // Map must be empty and the single-connection pool must be usable for a new transaction.
            assert!(state.connections.lock().await.is_empty());
            let next_tx = begin_transaction(&pool, &state).await.unwrap();
            commit_transaction(&state, next_tx).await.unwrap();

            pool.close().await;
        });
    }
}
