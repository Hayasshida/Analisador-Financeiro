# Tauri v2 with TypeScript domain logic and embedded SQLite via plugin-sql

We will build the application as a standalone local desktop executable using Tauri v2 with React + TypeScript (Vite) on the frontend and SQLite accessed through `@tauri-apps/plugin-sql`, keeping domain logic and OFX parsing in TypeScript modules rather than Rust commands or a separate local API server. This satisfies the zero-API, zero-Docker, double-click executable constraint while keeping business logic fast to iterate on and directly unit/integration testable with Vitest.

## Considered Options

- **Rust `#[tauri::command]` backend with `rusqlite`/`sqlx`**: stronger isolation in Rust, but slows iteration for a JS/TS-focused codebase and requires duplicating domain types across Rust and TypeScript.
- **Separate local HTTP API (Node/Express) + Docker**: rejected because the app must run as a single local executable with no external services or containers.

## Consequences

- Rust code stays minimal (Tauri shell, plugin registration, and any OS-level capability strictly unavailable in JS).
- Database access must sit behind a thin repository/adapter seam in TypeScript so tests can run against an in-memory SQLite instance without launching the Tauri runtime.

## Amendment: Minimal Pinned SQLite Transaction Layer in Rust

`@tauri-apps/plugin-sql` dispatches every JavaScript `execute` and `select` call against a pooled `sqlx::SqlitePool` without pinning a connection across calls. As a result, issuing `BEGIN IMMEDIATE`, intermediate statements, and `COMMIT`/`ROLLBACK` from TypeScript through `plugin-sql` is unsafe under connection pooling: statements can land on different connections, breaking atomicity or leaving uncommitted locks open.

To preserve atomic multi-statement SQLite transactions while keeping all business logic in TypeScript, we permit a narrow Rust transport layer in `src-tauri/src/sqlite_tx.rs` (wired in `src-tauri/src/lib.rs`) that borrows the plugin's `DbInstances` pool and exposes five low-level commands (`sql_tx_begin`, `sql_tx_execute`, `sql_tx_select`, `sql_tx_commit`, `sql_tx_rollback`) backed by a pinned `sqlx::pool::PoolConnection<Sqlite>` per active transaction. Standalone statements carrying `Uint8Array` parameters also reuse this `sql_tx_*` transport so SQLite binds byte arrays as real `BLOB` values identically inside and outside explicit transactions (avoiding `tauri-plugin-sql`'s JSON `TEXT` fallback).

### Constraints & Operational Consequences

- **No domain logic in Rust**: the Rust layer only manages pinned SQLite connection lifecycle, JSON/SQLite parameter binding and value decoding, and automatic orphan transaction rollback when a webview reloads (`PageLoadEvent::Started`), a window is destroyed (`WindowEvent::Destroyed`), or the application exits (`RunEvent::Exit`). Migrations, schemas, queries, and domain services remain exclusively in TypeScript behind `SqlExecutor`.
- **Explicit `sqlx` version coupling**: `src-tauri/Cargo.toml` declares a direct dependency on `sqlx = "0.9.1"` so `src-tauri/src/sqlite_tx.rs` matches the exact `sqlx` crate version exposed through `tauri_plugin_sql::DbPool::Sqlite(Pool<Sqlite>)`. Whenever `tauri-plugin-sql` is upgraded, the `sqlx` dependency in `src-tauri/Cargo.toml` must be kept aligned with `tauri-plugin-sql`'s `sqlx` version and verified via `cargo check` and `cargo test`.
