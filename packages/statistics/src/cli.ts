import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { generate } from "./generate.js";
import { publish } from "./publish.js";
import type { GenerationInputs } from "./schema.js";

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      experiences: { type: "string" },
      issues: { type: "string" },
      snapshots: { type: "string" },
      product: { type: "string", default: "nextcloud" },
      population: { type: "string", default: "release" },
      "evaluation-round": { type: "string" },
      "as-of": { type: "string" },
      "issue-as-of": { type: "string" },
      platform: { type: "string", default: "desktop" },
      touchpoint: { type: "string", default: "web" },
      browser: { type: "string", default: "chromium" },
      device: { type: "string", default: "desktop" },
      out: { type: "string", default: ".data/reports/nextcloud" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      "stats --input evaluations.json --experiences experiences.yaml --issues issues.yaml --snapshots snapshots.json --as-of ISO_TIMESTAMP [--evaluation-round ID] [--issue-as-of ISO_TIMESTAMP] [--product ID] [--population release|pr] [--platform desktop --touchpoint web --browser chromium --device desktop] [--out DIR]",
    );
    return;
  }
  for (const key of [
    "input",
    "experiences",
    "issues",
    "snapshots",
    "as-of",
  ] as const)
    if (!values[key]) throw new Error(`Missing --${key}; use --help`);
  const [evaluations, experiences, issues, snapshots] = await Promise.all([
    readFile(values.input!, "utf8").then(JSON.parse),
    readFile(values.experiences!, "utf8").then(parse),
    readFile(values.issues!, "utf8").then(parse),
    readFile(values.snapshots!, "utf8").then(JSON.parse),
  ]);
  const dataset = generate(
    { evaluations, experiences, issues, snapshots } as GenerationInputs,
    {
      productId: values.product!,
      population: values.population as "release" | "pr",
      evaluationRoundId: values["evaluation-round"],
      asOf: values["as-of"]!,
      issueAsOf: values["issue-as-of"],
      scope: {
        platform: values.platform!,
        touchpoint: values.touchpoint!,
        browser: values.browser!,
        device: values.device!,
      },
    },
  );
  await publish(dataset, { outDir: values.out! });
  console.log(
    `Published ${dataset.findings.findings.length} synthetic=${dataset.manifest.synthetic} findings for ${dataset.manifest.evaluationRoundId} to ${values.out} (${dataset.manifest.publicationRevision})`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
