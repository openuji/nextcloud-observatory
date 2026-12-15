/**
 * Package lint gate: enforces architectural invariants (`docs/architecture.md`)
 * and AST cyclomatic complexity limits (`scripts/complexity.mjs`).
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { checkComplexity } from "./complexity.mjs";

const EXPECTED_VIEWS = ["experiences.ts", "finding.ts", "findings.ts"];

async function listSources(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith(".")) continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await listSources(full));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) result.push(full);
  }
  return result.sort();
}

function collectImports(sourceFile) {
  const specifiers = [];
  for (const statement of sourceFile.statements) {
    if (
      (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      specifiers.push(statement.moduleSpecifier.text);
    }
  }
  return specifiers;
}

function resolveImportTarget(relFile, specifier) {
  if (!specifier.startsWith(".")) return specifier;
  const dir = posix.dirname(relFile);
  return posix.normalize(posix.join(dir, specifier)).replace(/\.js$/, ".ts");
}

function hasWallClockRead(sourceFile) {
  let found = false;
  function visit(node) {
    if (found) return;
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "Date" &&
      node.expression.name.text === "now"
    ) {
      found = true;
      return;
    }
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "Date" &&
      (!node.arguments || node.arguments.length === 0)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return found;
}

function checkFileInvariants(relFile, sourceFile) {
  const violations = [];
  const imports = collectImports(sourceFile);

  if (relFile.startsWith("src/views/")) {
    for (const spec of imports) {
      const target = resolveImportTarget(relFile, spec);
      if (target.startsWith("src/views/")) {
        violations.push(`${relFile}: view must not import another view (${spec})`);
      }
      if (target === "src/generate.ts" || target === "src/cli.ts" || target.startsWith("node:fs")) {
        violations.push(`${relFile}: view must not import ${spec}`);
      }
    }
    if (hasWallClockRead(sourceFile)) {
      violations.push(`${relFile}: view must not read the system clock`);
    }
  }

  if (relFile.startsWith("src/helpers/")) {
    for (const spec of imports) {
      const target = resolveImportTarget(relFile, spec);
      if (
        target.startsWith("src/views/") ||
        target === "src/generate.ts" ||
        target === "src/cli.ts" ||
        target.startsWith("node:fs")
      ) {
        violations.push(`${relFile}: helper must not import ${spec}`);
      }
    }
    if (hasWallClockRead(sourceFile)) {
      violations.push(`${relFile}: helper must not read the system clock`);
    }
  }

  if (relFile === "src/generate.ts") {
    for (const spec of imports) {
      const target = resolveImportTarget(relFile, spec);
      if (!target.startsWith("src/views/") && target !== "src/types.ts") {
        violations.push(`${relFile}: generate.ts may only import views and types (found ${spec})`);
      }
    }
  }

  return violations;
}

export async function checkArchitecture(root) {
  const violations = [];
  const viewsDir = join(root, "src/views");
  const viewEntries = (await readdir(viewsDir, { withFileTypes: true }).catch(() => []))
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort();

  if (JSON.stringify(viewEntries) !== JSON.stringify(EXPECTED_VIEWS)) {
    violations.push(
      `src/views/: expected exactly ${EXPECTED_VIEWS.join(", ")} (found ${viewEntries.join(", ") || "none"})`,
    );
  }

  const files = await listSources(join(root, "src"));
  for (const file of files) {
    const text = await readFile(file, "utf8");
    const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const relFile = relative(root, file).split(sep).join("/");
    violations.push(...checkFileInvariants(relFile, sourceFile));
  }

  return violations;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const archViolations = await checkArchitecture(root);
  const { violations: complexityViolations, warnings } = await checkComplexity(
    root,
    join(root, "scripts/complexity-baseline.json"),
  );

  if (process.argv.includes("--warnings") && warnings.length) {
    console.log(
      `Advisory complexity warnings (${warnings.length}):\n${warnings.map((w) => `  - ${w}`).join("\n")}`,
    );
  }

  const allViolations = [...archViolations, ...complexityViolations];
  if (allViolations.length) {
    console.error(
      `Lint violations (${allViolations.length}):\n${allViolations.map((v) => `  - ${v}`).join("\n")}`,
    );
    process.exit(1);
  }

  console.log(`lint: 0 violations, ${warnings.length} advisory warning(s)`);
}
