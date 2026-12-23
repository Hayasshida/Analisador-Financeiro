# Coding Standards

Judgement-call standards for `/code-review`. Mechanical rules live in `tsconfig.json`, `.dependency-cruiser.cjs`, and `.github/workflows/ci.yml` instead of here.

## Domain language & locale

- Match `GLOSSARY.md` across UI copy, errors, types, and test descriptions: pt-BR in user-facing copy, English in code and SQL identifiers mapped directly to the glossary.
- Keep monetary amounts as integer centavos (`*_cents`) in BRL (`R$`); never compute financial totals with floating-point reais.
- Reuse `getFinancialMonthWindow` for every monthly period query (**Lançamentos**, **Limites de Gasto Mensal**, Dashboard) instead of ad-hoc month-range math, and keep shared BRL helpers (`src/ui/brl.ts`) field-agnostic without form-specific error copy.

## Persistence & Tauri runtime parity

- Keep `src/packages/database/tauri.ts` and `src/packages/database/memory.ts` behaviourally aligned behind `SqlExecutor`: use `$1, $2, ...` positional SQL placeholders, run one DDL statement per `execute()` call in migrations, and serialize operations through the shared FIFO queue.
- Treat SQLite / Tauri IPC rejections as `unknown` (`Error | string`); use `isUniqueConstraintError` (or similar helpers in `src/packages/database`) rather than assuming `error instanceof Error`.
- SQLite `COLLATE NOCASE`, `LOWER()`, and `LIKE` fold ASCII only; normalize pt-BR text in TypeScript (`normalize("NFC").toLocaleLowerCase("pt-BR")`) for case-insensitive uniqueness, search, and OFX description deduplication.
- Deduplicate app bootstrap initialization (`main.tsx`) behind a shared promise so React `<StrictMode>` double-mounts never race `runMigrations()`.
- Scope every authenticated query, mutation, and delete by the active `user_id` inside SQL.

## UI state & async reloads

- Drive filtered lists from a single cancellation-safe `useEffect` (guarded by an `active` flag and a `reloadTick` counter) rather than setting list state directly inside mutation handlers with closed-over filter values. When a dependency triggers a reload without being read directly inside the effect body (e.g. `reloadTick` or a `user` field), reference it with `void dep;` inside the effect so Biome's `useExhaustiveDependencies` stays happy.
- Sync or reset any open edit form whenever an inline action or delete modifies the item currently being edited.
- Render full-list loading placeholders only before the first load completes (`!hasLoaded`), keeping the list mounted while filters change.
- Place shared pure UI helpers in dedicated modules (`src/ui/brl.ts`, `src/ui/dates.ts`, `src/ui/percent.ts`) rather than exporting them from a sibling `.tsx` component.
- Clear or gate async derived state (previews, impact counts, summaries) whenever its driving inputs change, verify the loaded result matches the active inputs before committing, and keep mutation-specific button labels (`saving`/`confirming`) separate from read/picker loading flags.

## Testing seam discipline

- Test observable behaviour against real in-memory SQLite (`useTestDatabase()`) and mount real React screens against `createApp(db)`. Avoid mocking internal modules or asserting on private implementation details.
- Keep feature UI tests in per-screen files (`src/ui/<Feature>.test.tsx`) sharing `src/test/ui-helpers.tsx` while still mounting `<AppRoot app={app} />`, so single-file TDD runs stay fast.
- In sections with nested subpanels that render their own `role="status"` banners, scope queries with `within(...)` or match the specific message via `findByText(...)` instead of a broad `findByRole("status")`.
- In production (`tauri`), `src/main.tsx` initializes SQLite through `@tauri-apps/plugin-sql`. In development (`npm run dev`), when the Tauri IPC runtime is absent (or with `?preview=memory`), `src/main.tsx` boots a dev-only in-memory preview with a visible banner so UI changes can be inspected in a browser; still use `npm run tauri dev` to verify native SQLite/file-picker behavior.
