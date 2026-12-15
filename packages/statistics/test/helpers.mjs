import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { generate, validateDataset } from "../dist/index.js";
import { makeBaseline } from "./fixtures/generate.mjs";
import {
  correlationExperiences,
  makeCorrelation,
} from "./fixtures/correlation.mjs";

export const root = new URL("../../../", import.meta.url);
export const readJSON = async (path) =>
  JSON.parse(await readFile(new URL(path, root), "utf8"));
export const experiences = parse(
  await readFile(
    new URL("observatories/nextcloud/experiences.yaml", root),
    "utf8",
  ),
);
export const issues = parse(
  await readFile(
    new URL("packages/statistics/test/fixtures/issues.yaml", root),
    "utf8",
  ),
);
export const snapshots = await readJSON(
  "packages/statistics/test/fixtures/issue-snapshots.json",
);
export const selection = {
  productId: "nextcloud",
  asOf: "2026-12-14T09:00:00Z",
};
export const baselineInputs = (evaluations = makeBaseline()) => ({
  evaluations,
  experiences: structuredClone(experiences),
  issues: structuredClone(issues),
  snapshots: structuredClone(snapshots),
});
export const correlationInputs = (evaluations = makeCorrelation()) => ({
  evaluations,
  experiences: structuredClone(correlationExperiences),
  issues: { revision: "no-issues-1", associations: [] },
  snapshots: [],
});
export function report(inputs = baselineInputs(), overrides = {}) {
  const result = generate(inputs, { ...selection, ...overrides });
  validateDataset(result);
  return result;
}
export const observations = (input) =>
  input.evaluationRounds.flatMap((c) =>
    c.executions.flatMap((e) => e.observations),
  );
export const operations = (input) =>
  input.evaluationRounds.flatMap((c) =>
    c.executions.flatMap((e) =>
      e.segments.flatMap((s) => s.paths.flatMap((p) => p.operations)),
    ),
  );
export const onlyDetail = (dataset) => Object.values(dataset.details)[0];
export const verification = (detail, evaluationRoundId, releaseId) =>
  detail.history.find(
    (v) =>
      v.evaluationRoundId === evaluationRoundId && v.releaseId === releaseId,
  ).results;
