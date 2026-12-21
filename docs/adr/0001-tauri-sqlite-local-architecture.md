# Tauri v2 with TypeScript domain logic and embedded SQLite via plugin-sql

We will build the application as a standalone local desktop executable using Tauri v2 with React + TypeScript (Vite) on the frontend and SQLite accessed through `@tauri-apps/plugin-sql`, keeping domain logic and OFX parsing in TypeScript modules rather than Rust commands or a separate local API server. This satisfies the zero-API, zero-Docker, double-click executable constraint while keeping business logic fast to iterate on and directly unit/integration testable with Vitest.

## Considered Options

- **Rust `#[tauri::command]` backend with `rusqlite`/`sqlx`**: stronger isolation in Rust, but slows iteration for a JS/TS-focused codebase and requires duplicating domain types across Rust and TypeScript.
- **Separate local HTTP API (Node/Express) + Docker**: rejected because the app must run as a single local executable with no external services or containers.

## Consequences

- Rust code stays minimal (Tauri shell, plugin registration, and any OS-level capability strictly unavailable in JS).
- Database access must sit behind a thin repository/adapter seam in TypeScript so tests can run against an in-memory SQLite instance without launching the Tauri runtime.
