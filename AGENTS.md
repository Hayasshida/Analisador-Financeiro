# AGENTS.md

## Communication

Respond to the user in pt-BR.

## Workspace

List repository files with `git ls-files -- ':!.agents'` so `src-tauri/target`, `node_modules`, and skill files are skipped on PowerShell 5.1.

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues (`Hayasshida/Analisador-Financeiro`) via the `gh` CLI. Read `docs/agents/issue-tracker.md` before running `gh` commands (PowerShell 5.1 / non-TTY flags).

### Triage labels

Uses the five canonical triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

### Deep-module packages

Packages are deep modules: see [src/packages/README.md](./src/packages/README.md) before adding or importing one.
