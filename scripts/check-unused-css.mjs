import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const CSS_PATH = "src/ui/styles.css";
const UI_DIR = "src/ui";

function collectSourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (
      /\.(ts|tsx)$/.test(entry) &&
      !/\.test\.(ts|tsx)$/.test(entry)
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function stripCssDeclarationBlocks(css) {
  let result = "";
  let depth = 0;
  for (const ch of css) {
    if (ch === "{") {
      depth += 1;
      result += " ";
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
      result += " ";
    } else if (depth === 0) {
      result += ch;
    }
  }
  return result;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasClassToken(source, token) {
  const pattern = new RegExp(
    `(?:^|[^a-zA-Z0-9_-])${escapeRegExp(token)}(?:$|[^a-zA-Z0-9_-])`,
  );
  return pattern.test(source);
}

const cssWithoutComments = readFileSync(CSS_PATH, "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const selectorsOnly = stripCssDeclarationBlocks(cssWithoutComments);

const definedClasses = new Set();
const classPattern = /\.([a-zA-Z_][a-zA-Z0-9_-]*)/g;
for (const match of selectorsOnly.matchAll(classPattern)) {
  definedClasses.add(match[1]);
}

const sourceFiles = [...collectSourceFiles(UI_DIR), "src/main.tsx"];
const combinedSource = sourceFiles
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

const unusedClasses = [];
for (const className of [...definedClasses].sort()) {
  if (hasClassToken(combinedSource, className)) {
    continue;
  }
  const modifierIndex = className.indexOf("--");
  if (modifierIndex > 0) {
    const dynamicPrefix = className.slice(0, modifierIndex + 2);
    if (combinedSource.includes(`${dynamicPrefix}\${`)) {
      continue;
    }
  }
  unusedClasses.push(className);
}

if (unusedClasses.length > 0) {
  console.error(
    `Found ${unusedClasses.length} unused CSS class(es) in ${CSS_PATH}:`,
  );
  for (const className of unusedClasses) {
    console.error(`  - .${className}`);
  }
  process.exit(1);
}

console.log(
  `No unused CSS classes found (${definedClasses.size} classes checked in ${CSS_PATH}).`,
);
