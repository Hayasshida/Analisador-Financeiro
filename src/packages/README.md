# Deep-Module Packages (`src/packages/`)

Each immediate child directory under `src/packages/` is a **deep module**: substantial behaviour hidden behind a small **interface** at a clean **seam**. Packages are flat (one tier under `src/packages/`); never nest one package inside another.

## Layout (see `src/packages/database/` and `src/packages/finance-app/`)

```text
src/packages/
  <name>/
    index.ts        ← entry point (public interface; import this from outside)
    tauri.ts        ← optional extra entry point (packages may expose several)
    memory.ts       ← optional extra entry point (e.g. test adapter)
    lib/            ← private implementation (hidden from callers and tests)
    tests/          ← co-located tests + fixtures (private; exercises entry points only)
```

Import a package **only through its entry points (its root files)**—never reach into `lib/` or any other subfolder. **Avoid barrel files**: instead of re-exporting an entire subtree through one giant `index.ts`, expose a few small, purpose-built root entry points (`index.ts`, `tauri.ts`, `memory.ts`, …) and keep implementation details hidden in subfolders.

## Rules enforced by `dependency-cruiser`

**Entry-point seam (`entrypoint-boundary-from-app`, `entrypoint-boundary-across-packages`)**: Code outside a package—whether app code or another package—may import only that package's root entry points, never anything inside any of its subfolders.

**Intra-package freedom**: Implementation files inside a package (`lib/` and root entry points) may import each other freely so refactoring stays local to the module.

**Tests through the entry points (`tests-through-entrypoints`, `tests-folder-is-private`)**: Files under `<name>/tests/` must exercise the module through its public entry points (and may import their own `tests/` fixtures), never reaching into any package's subfolder internals—not even their own. Non-test code may never import from any package's `tests/` folder.

**No cycles (`no-circular`)**: Value dependency cycles are forbidden across the codebase to keep module seams clean and navigable.

**Repo guardrails (`no-direct-tauri-sql`, `database-independent-of-app`, `no-direct-tauri-file-picker`, `file-picker-independent-of-app`)**: Only `src/packages/database/` may import `@tauri-apps/plugin-sql` (and it may not depend on `src/packages/finance-app/` or `src/ui/`), and only `src/packages/file-picker/` may import `@tauri-apps/plugin-dialog` or `@tauri-apps/plugin-fs` (and it may not depend on `src/packages/finance-app/`, `src/packages/database/`, or `src/ui/`).

## Running the check

```bash
npm run lint:boundaries
npm run check
```
