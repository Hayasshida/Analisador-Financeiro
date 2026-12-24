import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkRepoGuardrails } from "./check-guardrails.mjs";

const tempDirs = [];

function createTempRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), "guardrails-test-"));
  tempDirs.push(dir);
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(dir, relativePath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe("checkRepoGuardrails", () => {
  it("flags CI workflows that run cargo check without cargo test", () => {
    const missingTestsRepo = createTempRepo({
      ".github/workflows/ci.yml": `
jobs:
  rust-tauri:
    steps:
      - name: Check Rust crate
        run: cargo check --manifest-path src-tauri/Cargo.toml
`,
    });

    const failingResult = checkRepoGuardrails(missingTestsRepo);
    expect(failingResult.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "ci-runs-rust-tests",
          file: ".github/workflows/ci.yml",
        }),
      ]),
    );

    const validRepo = createTempRepo({
      ".github/workflows/ci.yml": `
jobs:
  rust-tauri:
    steps:
      - name: Check Rust crate
        run: cargo check --manifest-path src-tauri/Cargo.toml
      - name: Run Rust tests
        run: cargo test --manifest-path src-tauri/Cargo.toml
`,
    });

    const passingResult = checkRepoGuardrails(validRepo);
    expect(passingResult.violations).toEqual([]);
  });

  it("flags broad role='status' queries in composite-screen UI tests and nested SavingsGoalsSection, while allowing scoped or single-banner queries", () => {
    const repo = createTempRepo({
      "src/ui/UserAreaPanel.test.tsx": `
        it("bad", async () => {
          await screen.findByRole("status");
          expect(await within(profileSection).findByRole("status")).toBeInTheDocument();
        });
      `,
      "src/ui/PeopleCategoriesPanel.test.tsx": `
        it("bad multiline", async () => {
          screen.getByRole(
            "status"
          );
          await within(peopleSection).findByRole("status");
        });
      `,
      "src/ui/GoalsPanel.test.tsx": `
        it("bad savings status", async () => {
          await screen.queryByRole("status");
          await within(savingsSection).findByRole("status");
          await within(reloadedSavings).getByRole("status");
          await within(limitsSection).findByRole("status");
          await within(savingsSection).findByText(/objetivo de economia criado/i);
        });
      `,
      "src/ui/EntriesPanel.test.tsx": `
        it("bad cross-screen status", async () => {
          await screen.findByRole("status");
          await user.click(screen.getByRole("button", { name: /^área do usuário$/i }));
          await screen.findByRole("status");
          await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
          await screen.findByRole("status");
        });
      `,
      "src/ui/BankAccountsPanel.test.tsx": `
        it("single banner ok", async () => {
          await screen.findByRole("status");
        });
      `,
    });

    const result = checkRepoGuardrails(repo);
    expect(result.violations).toHaveLength(6);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/UserAreaPanel.test.tsx",
          line: 3,
        }),
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/PeopleCategoriesPanel.test.tsx",
          line: 3,
        }),
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/GoalsPanel.test.tsx",
          line: 3,
        }),
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/GoalsPanel.test.tsx",
          line: 4,
        }),
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/GoalsPanel.test.tsx",
          line: 5,
        }),
        expect.objectContaining({
          rule: "scoped-status-role-query",
          file: "src/ui/EntriesPanel.test.tsx",
          line: 5,
        }),
      ]),
    );
  });

  it("enforces ConfirmDeleteBar as the single owner of the confirm-delete-bar CSS class", () => {
    const repo = createTempRepo({
      "src/ui/ConfirmDeleteBar.tsx": `
        export function ConfirmDeleteBar() {
          return <div className="confirm-delete-bar" />;
        }
      `,
      "src/ui/styles.css": `.confirm-delete-bar { display: flex; }`,
      "src/ui/EntriesPanel.tsx": `
        export function EntriesPanel() {
          return <div className="confirm-delete-bar">hand-rolled</div>;
        }
      `,
      "src/ui/EntriesPanel.test.tsx": `
        // test files are allowed to mention confirm-delete-bar in assertions/comments
        const cls = "confirm-delete-bar";
      `,
    });

    const result = checkRepoGuardrails(repo);
    expect(result.violations).toEqual([
      expect.objectContaining({
        rule: "single-confirm-delete-bar",
        file: "src/ui/EntriesPanel.tsx",
        line: 3,
      }),
    ]);
  });

  it("flags avoided GLOSSARY.md terms in UI components and test descriptions while allowing database transaction terms and canonical glossary copy", () => {
    const repo = createTempRepo({
      "src/ui/SavingsGoalsSection.tsx": `
        export function SavingsGoalsSection() {
          return <p>Crie sua caixinha e acompanhe seu orçamento.</p>;
        }
      `,
      "src/ui/GoalsPanel.tsx": `
        export function GoalsPanel() {
          return <p>Acompanhe seus Objetivos de Economia e Limites de Gasto Mensal.</p>;
        }
      `,
      "src/packages/finance-app/tests/ofx-import.test.ts": `
        describe("OFX import", () => {
          it("imports unsigned PAYMENT transactions as outflows", () => {});
          it("imports unsigned Lançamentos correctly", () => {});
        });
      `,
      "src/packages/database/tests/database.test.ts": `
        describe("SQLite executor", () => {
          it("rolls back all writes when a transaction fails", () => {});
        });
      `,
    });

    const result = checkRepoGuardrails(repo);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "glossary-avoided-terms",
          file: "src/ui/SavingsGoalsSection.tsx",
          line: 3,
        }),
        expect.objectContaining({
          rule: "glossary-avoided-terms",
          file: "src/packages/finance-app/tests/ofx-import.test.ts",
          line: 3,
        }),
      ]),
    );
    expect(
      result.violations.filter(
        (v) => v.file === "src/packages/database/tests/database.test.ts",
      ),
    ).toEqual([]);
    expect(
      result.violations.filter((v) => v.file === "src/ui/GoalsPanel.tsx"),
    ).toEqual([]);
  });

  it("passes with zero guardrail violations on the current repository", () => {
    const result = checkRepoGuardrails(process.cwd());
    expect(result.violations).toEqual([]);
    expect(result.checkedFiles).toBeGreaterThan(0);
  });
});
