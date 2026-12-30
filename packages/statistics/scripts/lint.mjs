/** Lint gate: enforces the invariants in `docs/architecture.md` and the complexity limit. */
import { readdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { checkComplexity } from "./complexity.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const expectedViews = ["experiences.ts", "finding.ts", "findings.ts"];

/** What each layer may import; `cli.ts` and `index.ts` compose the others and are not restricted. */
const layers = [
  { files: /^views\//, mayImport: /^(helpers\/|evidence$|authored$)/ },
  { files: /^helpers\//, mayImport: /^(helpers\/|evidence$|authored$|node:crypto$)/ },
  { files: /^(evidence|authored)\.ts$/, mayImport: /^zod$/ },
];

function importTarget(file, specifier) {
  if (!specifier.startsWith(".")) return specifier;
  return posix.join(posix.dirname(file), specifier).replace(/\.js$/, "");
}

function readsClock(node) {
  const text = node.getText();
  const direct =
    (ts.isCallExpression(node) && /^(Date|performance)\.now\(/.test(text)) ||
    (ts.isNewExpression(node) && /^new Date(\(\))?$/.test(text));
  return direct || Boolean(ts.forEachChild(node, (child) => readsClock(child) || undefined));
}

function layerViolations(file, source) {
  const layer = layers.find(({ files }) => files.test(file));
  if (!layer) return file === "cli.ts" || file === "index.ts" ? [] : [`${file}: belongs to no layer`];
  const forbidden = ts
    .preProcessFile(source)
    .importedFiles.map(({ fileName }) => fileName)
    .filter((specifier) => !layer.mayImport.test(importTarget(file, specifier)))
    .map((specifier) => `${file}: must not import ${specifier}`);
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  return readsClock(parsed) ? [...forbidden, `${file}: must not read the system clock`] : forbidden;
}

const files = (await readdir(join(root, "src"), { recursive: true })).filter((file) => file.endsWith(".ts")).sort();
const views = files.filter((file) => file.startsWith("views/")).map((file) => file.slice("views/".length));
const complexity = await checkComplexity(root, join(root, "scripts/complexity-baseline.json"));
const violations = [
  ...(views.join() === expectedViews.join() ? [] : [`views/: expected exactly ${expectedViews.join(", ")}`]),
  ...(
    await Promise.all(files.map(async (file) => layerViolations(file, await readFile(join(root, "src", file), "utf8"))))
  ).flat(),
  ...complexity.violations,
];

for (const violation of violations) console.error(`- ${violation}`);
console.log(`lint: ${violations.length} violation(s), ${complexity.warnings.length} advisory warning(s)`);
process.exitCode = violations.length === 0 ? 0 : 1;
