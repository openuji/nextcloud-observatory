import test from "node:test";
import assert from "node:assert/strict";
import { canonical } from "../dist/canonical.js";
import { addExecution, subjectId } from "./fixtures/builders.mjs";
import { makeBaseline } from "./fixtures/generate.mjs";
import { makeCorrelation } from "./fixtures/correlation.mjs";
import {
  baselineInputs,
  correlationInputs,
  observations,
  operations,
  onlyDetail,
  report,
  verification,
} from "./helpers.mjs";

test("scenario and custom paths share one semantic finding across two experiences", () => {
  const dataset = report(correlationInputs());
  const detail = onlyDetail(dataset);
  assert.equal(dataset.findings.findings.length, 1);
  assert.equal(detail.summary.failureObservationCount, 6);
  assert.deepEqual(detail.summary.affectedReleases, ["33.0.12", "34.0.7"]);
  assert.deepEqual(detail.summary.currentExperienceIds, ["actions", "details"]);
  assert.equal(
    detail.observations.filter((o) => o.outcome === "passed").length,
    6,
  );
  assert.equal(detail.reproductionPaths.length, 6);
  assert.deepEqual(
    [...new Set(detail.paths.map((p) => p.resolver.id))].sort(),
    ["custom", "scenario"],
  );
  assert.deepEqual(
    detail.verification.map((v) => [
      v.results.failed.length,
      v.results.passed.length,
    ]),
    [
      [4, 0],
      [2, 2],
      [0, 4],
    ],
  );
  assert.ok(
    detail.reproductionPaths.every((p) =>
      p.observationIds.every(
        (id) =>
          detail.observations.find((o) => o.id === id).releaseId !== "35.0.4",
      ),
    ),
  );
  assert.ok(dataset.evidence.length > 0);
  assert.equal(
    detail.findingSubjectKey,
    '{"checkKind":"urn:openuji:check:focus-restore","invokingModalityId":"keyboard","invokingTransitionId":"urn:nextcloud:mock:open-settings","productId":"nextcloud","returningModalityId":"keyboard","returningTransitionId":"urn:nextcloud:mock:close-settings","version":2}',
  );
});
test("subsequent passing evidence changes current memberships without changing identity", () => {
  const dataset = report(
    correlationInputs(makeCorrelation({ subsequent: true })),
  );
  const previous = report(correlationInputs());
  const detail = onlyDetail(dataset);
  assert.equal(detail.summary.id, onlyDetail(previous).summary.id);
  assert.equal(detail.summary.failureObservationCount, 5);
  assert.deepEqual(
    detail.verification.map((v) => [
      v.results.failed.length,
      v.results.passed.length,
    ]),
    [
      [3, 1],
      [2, 2],
      [0, 4],
    ],
  );
  assert.equal(
    detail.observations.filter(
      (o) => o.evaluationRoundId === "correlation-2" && o.outcome === "passed",
    ).length,
    7,
  );
  assert.equal(detail.reproductionPaths.filter((p) => p.current).length, 5);
  assert.deepEqual(detail.summary.affectedReleases, ["33.0.12", "34.0.7"]);
  assert.ok(!("status" in detail.summary));
});
test("new concrete context, resolver and materialisation preserve finding identity", () => {
  const input = makeCorrelation();
  addExecution(input, input.evaluationRounds[0], {
    release: "33.0.12",
    journey: "extra",
    mode: "keyboard",
    actualModality: "keyboard",
    resolver: "custom",
    paths: [
      {
        id: "new-path",
        fileInstance: "new-file",
        subjects: [
          { id: "open-settings", materialisationId: "alternative-opener" },
          { id: "close-settings", materialisationId: "alternative-return" },
        ],
      },
    ],
    checks: [
      {
        checkKind: "urn:openuji:check:focus-restore",
        path: "new-path",
        invoking: "open-settings",
        returning: "close-settings",
        outcome: "failed",
      },
    ],
  });
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(
    detail.summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
  assert.equal(detail.summary.failureObservationCount, 7);
  assert.ok(
    detail.observations.some((o) =>
      o.materialisationRefs.includes("alternative-opener"),
    ),
  );
});
test("different invocation/return obligation produces a separate finding without a definition", () => {
  const input = makeCorrelation();
  input.subjects.push({
    ...input.subjects[0],
    id: subjectId("other-opener"),
    sourceIds: ["other-opener"],
  });
  addExecution(input, input.evaluationRounds[0], {
    release: "33.0.12",
    journey: "other",
    mode: "keyboard",
    actualModality: "keyboard",
    resolver: "scenario",
    paths: [{ id: "other", subjects: ["other-opener", "close-settings"] }],
    checks: [
      {
        checkKind: "urn:openuji:check:focus-restore",
        path: "other",
        invoking: "other-opener",
        returning: "close-settings",
        outcome: "failed",
      },
    ],
  });
  const dataset = report(correlationInputs(input));
  assert.equal(dataset.findings.findings.length, 2);
  assert.deepEqual(
    dataset.findings.findings.map((f) => f.failureObservationCount).sort(),
    [1, 6],
  );
  const other = Object.values(dataset.details).find(
    (d) => d.findingSubject.invokingTransitionId === subjectId("other-opener"),
  );
  assert.equal(other.observations.length, 1);
});
test("role-qualified actual modality pair separates relevant focus obligations", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const returning = execution.segments[0].paths[0].operations[1];
  returning.modalityId = "touch";
  returning.attempts[0].modalityId = "touch";
  const dataset = report(correlationInputs(input));
  assert.equal(dataset.findings.findings.length, 2);
  const touch = Object.values(dataset.details).find(
    (d) => d.findingSubject.returningModalityId === "touch",
  );
  assert.equal(touch.findingSubject.invokingModalityId, "keyboard");
  assert.equal(touch.findingSubject.returningModalityId, "touch");
  assert.equal(touch.summary.failureObservationCount, 1);
  assert.equal(touch.observations[0].id, execution.observations[0].id);
});
test("same axe rule on distinct stable controls stays separate", () => {
  const input = makeBaseline();
  input.subjects.push({
    ...input.subjects[0],
    id: subjectId("another-selection-control"),
    sourceIds: ["another-selection-control"],
  });
  const execution = input.evaluationRounds.at(-1).executions[0];
  const obs = execution.observations[0];
  obs.controlId = subjectId("another-selection-control");
  input.evaluationRounds
    .at(-1)
    .plannedExecutions.find(
      (s) => s.id === execution.plannedExecutionId,
    ).auditScopes[0].controlIds = [obs.controlId];
  const dataset = report(baselineInputs(input));
  assert.equal(dataset.findings.findings.length, 4);
  assert.equal(dataset.details.F1.summary.failureObservationCount, 5);
  const other = Object.values(dataset.details).find(
    (d) => d.findingSubject.controlId === obs.controlId,
  );
  assert.deepEqual(
    other.observations.map((o) => o.id),
    [obs.id],
  );
});
test("deduplicate identical ingestion, preserve distinct duplicate-looking observations", () => {
  const input = makeCorrelation();
  const original = input.evaluationRounds[0].executions[0].observations[0];
  input.evaluationRounds[0].executions[0].observations.push(
    structuredClone(original),
  );
  assert.equal(
    onlyDetail(report(correlationInputs(input))).summary
      .failureObservationCount,
    6,
  );
  const plan = input.evaluationRounds[0].plannedExecutions[0];
  const execution = input.evaluationRounds[0].executions[0];
  const path = execution.segments[0].paths[0];
  const suffix = "/another-occurrence";
  const sourceCheck = plan.checks[0];
  const anotherCheck = {
    ...structuredClone(sourceCheck),
    id: `${sourceCheck.id}${suffix}`,
  };
  anotherCheck.source.id += "-second-occurrence";
  for (const field of [
    "checkpointOperationId",
    "targetOperationId",
    "returningOperationId",
  ])
    anotherCheck[field] += suffix;
  anotherCheck.source.at = anotherCheck.checkpointOperationId;
  anotherCheck.source.target = anotherCheck.targetOperationId;
  plan.checks.push(anotherCheck);
  plan.operations.push(
    ...structuredClone(plan.operations).map((op) => ({
      ...op,
      id: op.id + suffix,
    })),
  );
  path.operations.push(
    ...structuredClone(path.operations).map((op) => ({
      ...op,
      id: op.id + suffix,
      planId: op.planId + suffix,
      attempts: op.attempts.map((attempt) => ({
        ...attempt,
        id: attempt.id + suffix,
      })),
    })),
  );
  const anotherResult = {
    ...structuredClone(original),
    id: original.id + suffix,
    checkId: anotherCheck.id,
    operationIds: original.operationIds.map((id) => id + suffix),
  };
  for (const field of [
    "checkpointOperationId",
    "targetOperationId",
    "invokingOperationId",
    "returningOperationId",
  ])
    anotherResult[field] += suffix;
  execution.checkObservers[anotherCheck.id] = original.observerId;
  execution.observations.push(anotherResult);
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 7);
  assert.equal(
    onlyDetail(dataset).reproductionPaths.find((p) =>
      p.observationIds.includes(original.id),
    ).observationIds.length,
    2,
  );
  input.evaluationRounds.push(structuredClone(input.evaluationRounds[0]));
  assert.equal(canonical(report(correlationInputs(input))), canonical(dataset));
});
test("shuffled unordered collections preserve identical output; traces retain their order", () => {
  const input = makeBaseline();
  const before = report(baselineInputs(input));
  input.subjects.reverse();

  input.evaluationRounds.reverse();
  input.findingAliases.reverse();
  for (const c of input.evaluationRounds) {
    c.executions.reverse();
    c.plannedExecutions.reverse();
    for (const plannedExecution of c.plannedExecutions) {
      plannedExecution.operations.reverse();
      plannedExecution.checks.reverse();
    }
    for (const e of c.executions) {
      e.segments.reverse();
      e.observations.reverse();
      for (const s of e.segments) s.paths.reverse();
    }
  }
  assert.equal(canonical(report(baselineInputs(input))), canonical(before));
});
test("materialisation absence and method revision do not split semantic findings", () => {
  const input = makeCorrelation();
  for (const op of operations(input)) {
    delete op.materialisationId;
    for (const attempt of op.attempts) delete attempt.materialisationId;
  }
  for (const obs of observations(input)) obs.observerVersion = "mock-2";
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(
    detail.summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
  assert.ok(
    detail.observations.every(
      (o) =>
        o.materialisationRefs.length === 0 && o.observerVersion === "mock-2",
    ),
  );
});
test("canonical subject aliases preserve identity; short IDs in other documents do not", () => {
  const input = makeCorrelation();
  const alias = "urn:other-document:open-settings";
  for (const op of operations(input))
    if (op.subjectId === subjectId("open-settings")) op.subjectId = alias;
  for (const c of input.evaluationRounds)
    for (const s of c.plannedExecutions) {
      for (const op of s.operations)
        if (op.subjectId === subjectId("open-settings")) op.subjectId = alias;
      for (const check of s.checks) {
        check.invokingTransitionId = alias;
        check.source.references.targetEdge = alias;
      }
    }
  for (const obs of observations(input)) obs.invokingTransitionId = alias;
  input.subjectAliases.push({ from: alias, to: subjectId("open-settings") });
  assert.equal(
    onlyDetail(report(correlationInputs(input))).summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
  input.subjectAliases = [];
  input.subjects.push({
    ...input.subjects[0],
    id: alias,
    documentId: "urn:other-document:model",
  });
  const other = onlyDetail(report(correlationInputs(input)));
  assert.notEqual(
    other.summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
});
