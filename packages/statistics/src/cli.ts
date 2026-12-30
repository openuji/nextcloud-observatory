#!/usr/bin/env node
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { experiencesFileSchema, issuesFileSchema } from "./authored.js";
import { evaluationSchema, evidenceSchema, type Evidence } from "./evidence.js";
import { generateExperiences } from "./views/experiences.js";
import { generateFindingDetails } from "./views/finding.js";
import { generateFindings } from "./views/findings.js";

const usage = `Usage: statistics <input directory> <output directory>

Input:   evidence/*.json, experiences.yaml, issues.yaml
Output:  experiences.json, findings.json, finding.json`;

async function main(args: readonly string[]): Promise<void> {
  const [input, output, ...rest] = args;
  if (!input || !output || rest.length > 0) throw new Error(usage);

  const evidence = await readEvidence(join(input, "evidence"));
  const { experiences } = await readYaml(join(input, "experiences.yaml"), experiencesFileSchema);
  const { associations } = await readYaml(join(input, "issues.yaml"), issuesFileSchema);
  const views = {
    "experiences.json": generateExperiences(evidence, experiences),
    "findings.json": generateFindings(evidence, experiences, associations),
    "finding.json": generateFindingDetails(evidence, experiences, associations),
  };

  await mkdir(output, { recursive: true });
  for (const [name, view] of Object.entries(views)) {
    await writeFile(join(output, name), `${JSON.stringify(view, null, 2)}\n`);
  }
  console.log(`Wrote ${Object.keys(views).join(", ")} to ${output}`);
}

async function readEvidence(directory: string): Promise<Evidence> {
  const names = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  const evaluations = await Promise.all(names.map((name) => readJson(join(directory, name), evaluationSchema)));
  return validated(directory, evaluations, evidenceSchema);
}

async function readJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return validated(path, parsed(path, await readFile(path, "utf8"), JSON.parse), schema);
}

async function readYaml<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return validated(path, parsed(path, await readFile(path, "utf8"), parseYaml), schema);
}

function parsed(path: string, content: string, parse: (content: string) => unknown): unknown {
  try {
    return parse(content);
  } catch (cause) {
    throw new Error(`${path}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}

function validated<T>(path: string, value: unknown, schema: z.ZodType<T>): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`${path}:\n${z.prettifyError(result.error)}`);
  return result.data;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
