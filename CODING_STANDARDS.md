# Coding Standards

Judgement-call standards for `/code-review`. Mechanical rules live in `tsconfig.json`, `.dependency-cruiser.cjs`, `biome.json`, `knip.json`, `scripts/check-unused-css.mjs`, `scripts/check-guardrails.mjs`, and `.github/workflows/ci.yml` instead of here.

## Domain language & locale

- Match `GLOSSARY.md` across UI copy, errors, types, and test descriptions: pt-BR (with proper singular/plural inflection and canonical capitalization) in user-facing copy, English in code and SQL identifiers mapped directly to the glossary.
- Keep monetary amounts as integer centavos (`*_cents`) in BRL (`R$`); never compute financial totals with floating-point reais.
- Reuse `getFinancialMonthWindow` (and `tryGetFinancialMonthWindow` for live UI previews) for every monthly period query (**Lançamentos**, **Limites de Gasto Mensal**, Dashboard) instead of ad-hoc month-range math, and keep shared BRL helpers (`src/ui/brl.ts`) field-agnostic without form-specific error copy.

## Persistence & Tauri runtime parity

- Keep `src/packages/database/tauri.ts` and `src/packages/database/memory.ts` behaviourally aligned behind `SqlExecutor`: use `$1, $2, ...` positional SQL placeholders, normalize params identically for standalone and transactional queries, run one DDL statement per `execute()` call in migrations, and serialize operations through the shared FIFO queue.
- Treat SQLite / Tauri IPC rejections as `unknown` (`Error | string`); use `isUniqueConstraintError` (or similar helpers in `src/packages/database`) rather than assuming `error instanceof Error`.
- SQLite `COLLATE NOCASE`, `LOWER()`, and `LIKE` fold ASCII only; normalize pt-BR text in TypeScript (`normalize("NFC").toLocaleLowerCase("pt-BR")`) for case-insensitive uniqueness, search, and OFX description deduplication.
- Deduplicate app bootstrap initialization (`main.tsx`) behind a shared promise so React `<StrictMode>` double-mounts never race `runMigrations()`.
- Scope every authenticated query, mutation, and delete by the active `user_id` inside SQL.

## UI state & async reloads

- Drive filtered lists from a single cancellation-safe `useEffect` (guarded by an `active` flag and a `reloadTick` counter) rather than setting list state directly inside mutation handlers with closed-over filter values.
- Route destructive confirmations through `ConfirmDeleteBar` and CRUD/settings panel mutations through `usePanelAction` (placing post-success state updates inside `onSuccess`), clearing delete-confirmation state inside `finally` (never before the async delete starts and never only on the success path) so `"Excluindo..."` stays visible while pending and stale confirmations cannot linger on error.
- Sync or reset any open edit form whenever an inline action or delete modifies the item currently being edited.
- Render full-list loading placeholders only before the first load completes (`!hasLoaded`), keeping the list mounted while filters change.
- Place shared pure UI helpers in dedicated modules (`src/ui/brl.ts`, `src/ui/dates.ts`, `src/ui/percent.ts`) rather than exporting them from a sibling `.tsx` component.
- Clear or gate async derived state (previews, impact counts, summaries) whenever its driving inputs change, verify the loaded result matches the active inputs before committing, and keep mutation-specific button labels (`saving`/`confirming`) separate from read/picker loading flags.

## Testing seam discipline

- Test observable behaviour against real in-memory SQLite (`useTestDatabase()`) and mount real React screens against `createApp(db)`. Avoid mocking internal modules or asserting on private implementation details.
- Keep feature UI tests in per-screen files (`src/ui/<Feature>.test.tsx`) sharing `src/test/ui-helpers.tsx` while still mounting `<AppRoot app={app} />`, so single-file TDD runs stay fast.
- After mutations on `reloadTick`-driven panels, asynchronously await the reloaded DOM state (`findBy*` or `waitFor`) instead of asserting synchronously right after a status banner appears.
- Whenever introducing a new screen or section with sibling or nested `role="status"` banners, scope queries with `within(...)` or match the specific message via `findByText(...)` instead of a broad `findByRole("status")` (known composite screens are enforced by `scripts/check-guardrails.mjs`).
- In production (`tauri`), `src/main.tsx` initializes SQLite through `@tauri-apps/plugin-sql`. In development (`npm run dev`), when the Tauri IPC runtime is absent (or with `?preview=memory`), `src/main.tsx` boots a dev-only in-memory preview with a visible banner so UI changes can be inspected in a browser; still use `npm run tauri dev` to verify native SQLite/file-picker behavior.
