import test from "node:test";
import assert from "node:assert/strict";
import { generate } from "../dist/index.js";
import { prepare, actualCheckOperations } from "../dist/normalize.js";
import { selectEvaluation } from "../dist/selection.js";
import { collectEvidence } from "../dist/observations.js";
import { buildFindings } from "../dist/findings.js";
import { buildExperiences } from "../dist/experiences.js";
import { finalizeDataset, resolveDatasetEvidence } from "../dist/dataset.js";
import {
  baselineInputs,
  correlationInputs,
  observations,
  onlyDetail,
  report,
  selection,
} from "./helpers.mjs";

function freezeFacts(value, visited = new WeakSet()) {
  if (!value || typeof value !== "object" || visited.has(value)) return value;
  visited.add(value);
  const children =
    value instanceof Map ? [...value.values()] : Object.values(value);
  for (const child of children) freezeFacts(child, visited);
  return Object.freeze(value);
}

test("frozen source facts retain the original baseline and correlation content revisions", () => {
  // Captured from the reviewed implementation before the refactor, including all evidence.
  for (const [inputs, revision] of [
    [
      baselineInputs(),
      "r-db62b67411685ee4f2b9b415b3318bbb8488c8d864f510cbce06c33bfb9022ba",
    ],
    [
      correlationInputs(),
      "r-e6d8ab15b7758d308b885dc3ec8616660c002a8b648a6ece49a0b6aa9d3aaf6e",
    ],
  ]) {
    freezeFacts(inputs);
    const dataset = generate(inputs, freezeFacts({ ...selection }));
    assert.equal(dataset.manifest.publicationRevision, revision);
    assert.ok(
      Object.values(dataset.details).every(
        (detail) => detail.publicationRevision === revision,
      ),
    );
  }
});

test("finding and matrix projections consume frozen resolved facts without changing their collections", () => {
  const prepared = freezeFacts(prepare(correlationInputs()));
  const selected = freezeFacts(selectEvaluation(prepared, selection));
  const evidence = freezeFacts(
    collectEvidence(prepared, selected.cycles, selected),
  );
  const findings = freezeFacts(buildFindings(prepared, evidence, selected));
  const rows = buildExperiences(prepared, evidence, selected, findings);
  assert.equal(findings.summaries.length, 1);
  assert.equal(findings.summaries[0].failureObservationCount, 6);
  assert.equal(evidence.records.length, 12);
  assert.deepEqual(
    rows.map((row) => row.journeyCount),
    [4, 4],
  );
  for (const row of rows)
    assert.deepEqual(
      selected.releaseIds.map(
        (releaseId) => row.releases[releaseId].findingCount,
      ),
      [1, 1, 0],
    );
});

test("planned joins leave repeated operation occurrences unresolved and retain explicit gaps", () => {
  for (const [repeatedIndex, outcome] of [
    [0, "missing-result"],
    [1, "not-executed"],
  ]) {
    const inputs = correlationInputs();
    const execution = inputs.evaluations.cycles[0].executions[0];
    const path = execution.segments[0].paths[0];
    const unambiguousId = path.operations[1 - repeatedIndex].id;
    const duplicate = structuredClone(path.operations[repeatedIndex]);
    duplicate.id += "/repeat";
    for (const attempt of duplicate.attempts) attempt.id += "/repeat";
    path.operations.push(duplicate);
    execution.observations = [];

    const prepared = prepare(inputs);
    const check = prepared.slots.get(execution.slotId).checks[0];
    const actual = actualCheckOperations(
      check,
      prepared.operationsByExecutionPlan.get(execution.id),
    );
    assert.equal(
      actual.roleOperationIds[repeatedIndex === 0 ? "invoking" : "returning"],
      undefined,
    );
    const detail = onlyDetail(report(inputs));
    const refs = detail.verification.find(
      (verification) => verification.releaseId === "33.0.12",
    ).results[outcome];
    assert.equal(refs.length, 1);
    assert.deepEqual(refs[0].operationIds, [unambiguousId]);
    assert.equal(refs[0].plannedOperations.length, 2);
    assert.equal(refs[0].observationId, undefined);
  }
});

test("revision finalization stamps frozen projections without modifying the draft", () => {
  const dataset = report(correlationInputs());
  const draft = freezeFacts({
    ...dataset,
    manifest: { ...dataset.manifest, publicationRevision: "" },
    experiences: { ...dataset.experiences, publicationRevision: "" },
    findings: { ...dataset.findings, publicationRevision: "" },
    details: Object.fromEntries(
      Object.entries(dataset.details).map(([id, detail]) => [
        id,
        { ...detail, publicationRevision: "" },
      ]),
    ),
    evidence: [],
  });
  const finalized = finalizeDataset(draft, freezeFacts(dataset.evidence));
  assert.equal(
    finalized.manifest.publicationRevision,
    dataset.manifest.publicationRevision,
  );
  assert.equal(
    finalized.findings.publicationRevision,
    dataset.manifest.publicationRevision,
  );
  assert.equal(
    finalized.experiences.publicationRevision,
    dataset.manifest.publicationRevision,
  );
  assert.equal(
    onlyDetail(finalized).publicationRevision,
    dataset.manifest.publicationRevision,
  );
  assert.equal(draft.manifest.publicationRevision, "");
  assert.equal(onlyDetail(draft).publicationRevision, "");
});

test("evidence finalization resolves diagnostic-only references without mutating its input", () => {
  const inputs = correlationInputs();
  for (const observation of observations(inputs.evaluations))
    observation.outcome = "invalid-result";
  const dataset = freezeFacts(report(inputs));
  assert.deepEqual(dataset.details, {});
  const before = dataset.manifest.diagnostics.find(
    (diagnostic) => diagnostic.code === "invalid-result",
  );
  const supplied = before.record.evidence.find(
    (evidence) => evidence.availability === "available",
  );
  assert.ok(supplied);

  const resolved = resolveDatasetEvidence(dataset, []);
  assert.deepEqual(resolved.evidence, []);
  assert.equal(
    resolved.manifest.diagnostics.filter(
      (diagnostic) => diagnostic.code === "evidence-unavailable",
    ).length,
    12,
  );
  const after = resolved.manifest.diagnostics.find(
    (diagnostic) =>
      diagnostic.observationId === before.observationId &&
      diagnostic.code === before.code,
  );
  assert.ok(
    after.record.evidence.some(
      (evidence) =>
        evidence.availability === "unavailable" &&
        evidence.reason === `Evidence asset was not supplied: ${supplied.href}`,
    ),
  );
  assert.deepEqual(after.record.evidence[0], before.record.evidence[0]);
  assert.deepEqual(after.record.evidence.at(-1), {
    availability: "unavailable",
    reason: `Evidence asset was not supplied: ${supplied.href}`,
  });
  assert.equal(supplied.availability, "available");
});
