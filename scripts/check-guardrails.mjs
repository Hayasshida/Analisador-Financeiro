import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CI_WORKFLOW_RELATIVE_PATH = ".github/workflows/ci.yml";

const COMPOSITE_STATUS_TEST_FILES = new Set([
  "src/ui/UserAreaPanel.test.tsx",
  "src/ui/PeopleCategoriesPanel.test.tsx",
  "src/ui/GoalsPanel.test.tsx",
]);

const SCREEN_STATUS_QUERY_REGEX =
  /\bscreen\s*\.\s*(?:find|get|query)ByRole\s*\(\s*["']status["']/g;

const SAVINGS_WITHIN_STATUS_QUERY_REGEX =
  /\bwithin\s*\(\s*[a-zA-Z0-9_$]*savings[a-zA-Z0-9_$]*\s*\)\s*\.\s*(?:find|get|query)ByRole\s*\(\s*["']status["']/gi;

const TEST_BOUNDARY_REGEX = /\b(?:it|test)\s*\(/g;

const COMPOSITE_NAV_REGEX =
  /name\s*:\s*(?:\/\^?(área do usuário|pessoas e categorias|metas)\$?\/i|["'](Área do Usuário|Pessoas e Categorias|Metas)["'])/gi;

const SINGLE_BANNER_NAV_REGEX =
  /name\s*:\s*(?:\/\^?(?:dashboard|contas bancárias|lançamentos|importação ofx|sair)\$?\/i|["'](?:Dashboard|Contas Bancárias|Lançamentos|Importação OFX|Sair)["'])/gi;

function toPosixPath(filePath) {
  return filePath.replaceAll("\\", "/");
}

function getLineNumber(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function collectFiles(dir, predicate) {
  if (!existsSync(dir)) {
    return [];
  }
  const files = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectFiles(fullPath, predicate));
    } else if (predicate(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
}

function checkCiRunsRustTests(rootDir, violations, scannedFiles) {
  const ciPath = join(rootDir, CI_WORKFLOW_RELATIVE_PATH);
  if (!existsSync(ciPath)) {
    return;
  }

  scannedFiles.add(CI_WORKFLOW_RELATIVE_PATH);
  const content = readFileSync(ciPath, "utf8");
  if (!/\bcargo\s+test\b[^\r\n]*src-tauri\/Cargo\.toml/.test(content)) {
    violations.push({
      rule: "ci-runs-rust-tests",
      file: CI_WORKFLOW_RELATIVE_PATH,
      line: 1,
      message:
        "CI workflow must execute `cargo test --manifest-path src-tauri/Cargo.toml` in the Rust job.",
    });
  }
}

function checkScopedStatusRoleQueries(rootDir, violations, scannedFiles) {
  const uiDir = join(rootDir, "src", "ui");
  const testFiles = collectFiles(uiDir, (file) =>
    /\.test\.tsx$/.test(toPosixPath(file)),
  );

  for (const fullPath of testFiles) {
    const relPath = toPosixPath(relative(rootDir, fullPath));
    scannedFiles.add(relPath);
    const content = readFileSync(fullPath, "utf8");

    if (COMPOSITE_STATUS_TEST_FILES.has(relPath)) {
      for (const match of content.matchAll(SCREEN_STATUS_QUERY_REGEX)) {
        violations.push({
          rule: "scoped-status-role-query",
          file: relPath,
          line: getLineNumber(content, match.index ?? 0),
          message:
            'Avoid broad `screen.*ByRole("status")` in composite-screen tests; scope with `within(section)` or match specific text with `findByText(...)`.',
        });
      }

      if (relPath === "src/ui/GoalsPanel.test.tsx") {
        for (const match of content.matchAll(
          SAVINGS_WITHIN_STATUS_QUERY_REGEX,
        )) {
          violations.push({
            rule: "scoped-status-role-query",
            file: relPath,
            line: getLineNumber(content, match.index ?? 0),
            message:
              'Avoid `within(savings*).ByRole("status")` because SavingsGoalsSection nests GoalContributionsPanel; match the specific message via `findByText(...)`.',
          });
        }
      }
      continue;
    }

    const events = [];
    for (const match of content.matchAll(TEST_BOUNDARY_REGEX)) {
      events.push({ index: match.index ?? 0, type: "reset" });
    }
    for (const match of content.matchAll(COMPOSITE_NAV_REGEX)) {
      events.push({
        index: match.index ?? 0,
        type: "composite",
        label: match[1] ?? match[2] ?? "composite screen",
      });
    }
    for (const match of content.matchAll(SINGLE_BANNER_NAV_REGEX)) {
      events.push({ index: match.index ?? 0, type: "reset" });
    }
    for (const match of content.matchAll(SCREEN_STATUS_QUERY_REGEX)) {
      events.push({ index: match.index ?? 0, type: "query" });
    }

    events.sort((a, b) => a.index - b.index);
    let activeComposite = null;
    for (const event of events) {
      if (event.type === "reset") {
        activeComposite = null;
      } else if (event.type === "composite") {
        activeComposite = event.label;
      } else if (event.type === "query" && activeComposite !== null) {
        violations.push({
          rule: "scoped-status-role-query",
          file: relPath,
          line: getLineNumber(content, event.index),
          message: `Avoid broad \`screen.*ByRole("status")\` while on composite screen "${activeComposite}"; scope with \`within(section)\` or \`findByText(...)\`.`,
        });
      }
    }
  }
}

const CONFIRM_DELETE_BAR_OWNER = "src/ui/ConfirmDeleteBar.tsx";
const CONFIRM_DELETE_BAR_REGEX =
  /(?:^|[^a-zA-Z0-9_-])confirm-delete-bar(?:$|[^a-zA-Z0-9_-])/g;

function checkSingleConfirmDeleteBar(rootDir, violations, scannedFiles) {
  const srcDir = join(rootDir, "src");
  const sourceFiles = collectFiles(srcDir, (file) => {
    const posix = toPosixPath(file);
    return /\.(ts|tsx)$/.test(posix) && !/\.test\.(ts|tsx)$/.test(posix);
  });

  for (const fullPath of sourceFiles) {
    const relPath = toPosixPath(relative(rootDir, fullPath));
    scannedFiles.add(relPath);
    if (relPath === CONFIRM_DELETE_BAR_OWNER) {
      continue;
    }

    const content = readFileSync(fullPath, "utf8");
    for (const match of content.matchAll(CONFIRM_DELETE_BAR_REGEX)) {
      const tokenOffset = match[0].indexOf("confirm-delete-bar");
      violations.push({
        rule: "single-confirm-delete-bar",
        file: relPath,
        line: getLineNumber(content, (match.index ?? 0) + tokenOffset),
        message:
          "Use the shared `ConfirmDeleteBar` component (`src/ui/ConfirmDeleteBar.tsx`) instead of hand-rolling `.confirm-delete-bar` markup.",
      });
    }
  }
}

const AVOIDED_GLOSSARY_TERMS_ALL_REGEX =
  /(?<![\p{L}\p{N}_])(transactions?|transa[çc][ãa]o|transa[çc][õo]es|caixinha|cofrinho|budget|or[çc]amento|pagador|benefici[áa]rio|respons[áa]vel)(?![\p{L}\p{N}_])/giu;

const AVOIDED_GLOSSARY_TERMS_DB_TEST_REGEX =
  /(?<![\p{L}\p{N}_])(transa[çc][ãa]o|transa[çc][õo]es|caixinha|cofrinho|budget|or[çc]amento|pagador|benefici[áa]rio|respons[áa]vel)(?![\p{L}\p{N}_])/giu;

const TEST_TITLE_REGEX =
  /\b(?:describe|it|test)(?:\.(?:only|skip))?\s*\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|`((?:\\.|[^`\\])*)`)/g;

function checkGlossaryAvoidedTerms(rootDir, violations, scannedFiles) {
  const uiDir = join(rootDir, "src", "ui");
  const uiFiles = collectFiles(uiDir, (file) => {
    const posix = toPosixPath(file);
    return /\.tsx$/.test(posix) && !/\.test\.tsx$/.test(posix);
  });

  for (const fullPath of uiFiles) {
    const relPath = toPosixPath(relative(rootDir, fullPath));
    scannedFiles.add(relPath);
    const content = readFileSync(fullPath, "utf8");
    for (const match of content.matchAll(AVOIDED_GLOSSARY_TERMS_ALL_REGEX)) {
      violations.push({
        rule: "glossary-avoided-terms",
        file: relPath,
        line: getLineNumber(content, match.index ?? 0),
        message: `Avoid non-glossary term "${match[1]}" in UI code; use canonical terms from GLOSSARY.md.`,
      });
    }
  }

  const srcDir = join(rootDir, "src");
  const testFiles = collectFiles(srcDir, (file) =>
    /\.test\.(ts|tsx)$/.test(toPosixPath(file)),
  );

  for (const fullPath of testFiles) {
    const relPath = toPosixPath(relative(rootDir, fullPath));
    scannedFiles.add(relPath);
    const content = readFileSync(fullPath, "utf8");
    const termRegex = relPath.startsWith("src/packages/database/")
      ? AVOIDED_GLOSSARY_TERMS_DB_TEST_REGEX
      : AVOIDED_GLOSSARY_TERMS_ALL_REGEX;

    for (const titleMatch of content.matchAll(TEST_TITLE_REGEX)) {
      const titleText =
        titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? "";
      for (const termMatch of titleText.matchAll(termRegex)) {
        violations.push({
          rule: "glossary-avoided-terms",
          file: relPath,
          line: getLineNumber(content, titleMatch.index ?? 0),
          message: `Avoid non-glossary term "${termMatch[1]}" in test description; use canonical terms from GLOSSARY.md.`,
        });
      }
    }
  }
}

export function checkRepoGuardrails(rootDir = process.cwd()) {
  const normalizedRoot = resolve(rootDir);
  const violations = [];
  const scannedFiles = new Set();

  checkCiRunsRustTests(normalizedRoot, violations, scannedFiles);
  checkScopedStatusRoleQueries(normalizedRoot, violations, scannedFiles);
  checkSingleConfirmDeleteBar(normalizedRoot, violations, scannedFiles);
  checkGlossaryAvoidedTerms(normalizedRoot, violations, scannedFiles);

  return { violations, checkedFiles: scannedFiles.size };
}

function isExecutedDirectly() {
  const entryPath = process.argv[1];
  if (!entryPath) {
    return false;
  }
  return import.meta.url === pathToFileURL(resolve(entryPath)).href;
}

if (isExecutedDirectly()) {
  const { violations, checkedFiles } = checkRepoGuardrails(process.cwd());
  if (violations.length > 0) {
    console.error(`Found ${violations.length} guardrail violation(s):`);
    for (const violation of violations) {
      console.error(
        `  - [${violation.rule}] ${violation.file}:${violation.line} — ${violation.message}`,
      );
    }
    process.exit(1);
  }
  console.log(`Guardrail checks passed (${checkedFiles} file(s) scanned).`);
}
