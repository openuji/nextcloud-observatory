import test from "node:test";
import assert from "node:assert/strict";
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

test("unknown relevant actual modality retains an uncorrelated failure and marks cells partial", () => {
  const input = makeCorrelation();
  const op =
    input.evaluationRounds[0].executions[0].segments[0].paths[0].operations[0];
  delete op.modalityId;
  delete op.attempts[0].modalityId;
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 5);
  const diagnostic = dataset.manifest.diagnostics.find(
    (d) => d.code === "uncorrelated-failure",
  );
  assert.equal(
    diagnostic.observationId,
    input.evaluationRounds[0].executions[0].observations[0].id,
  );
  assert.equal(diagnostic.record.observation.outcome, "failed");
  assert.ok(diagnostic.record.paths.length);
  assert.ok(
    dataset.experiences.experiences.every(
      (e) => e.releases["33.0.12"].availability === "partial",
    ),
  );
  assert.equal(dataset.findings.incomplete, true);
});
test("unknown semantic identity is retained rather than merged into another finding", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const check = input.evaluationRounds[0].plannedExecutions.find(
    (s) => s.id === execution.plannedExecutionId,
  ).checks[0];
  delete check.invokingTransitionId;
  delete check.source.references.targetEdge;
  delete execution.observations[0].invokingTransitionId;
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 5);
  assert.ok(
    dataset.manifest.diagnostics.some(
      (d) =>
        d.code === "uncorrelated-failure" &&
        d.observationId === execution.observations[0].id,
    ),
  );
});
test("unverifiable and invalid outcomes create neither findings nor clean zeroes", () => {
  for (const outcome of ["unverifiable", "invalid-result"]) {
    const input = makeCorrelation();
    for (const obs of observations(input)) obs.outcome = outcome;
    const dataset = report(correlationInputs(input));
    assert.deepEqual(dataset.findings.findings, []);
    assert.ok(
      dataset.experiences.experiences.every((e) =>
        Object.values(e.releases).every(
          (c) => c.availability === "not-evaluated" && c.findingCount === null,
        ),
      ),
    );
    if (outcome === "invalid-result")
      assert.ok(
        dataset.manifest.diagnostics.some(
          (d) =>
            d.code === "invalid-result" &&
            d.record.outcome === "invalid-result",
        ),
      );
  }
});
test("known not-applicable checks and missing reached checks remain distinct verification states", () => {
  const input = makeBaseline();
  const execution = input.evaluationRounds
    .at(-1)
    .executions.find(
      (e) =>
        e.testId === "B" &&
        e.releaseId === "34.0.7" &&
        e.observations.some((o) => o.type === "check-result"),
    );
  const plannedExecution = input.evaluationRounds
    .at(-1)
    .plannedExecutions.find((s) => s.id === execution.plannedExecutionId);
  execution.observations = [];
  let dataset = report(baselineInputs(input));
  assert.equal(
    verification(dataset.details.F3, "cycle-3", "34.0.7")["missing-result"]
      .length,
    1,
  );
  plannedExecution.checks[0].applicability = "not-applicable";
  dataset = report(baselineInputs(input));
  assert.equal(
    verification(dataset.details.F3, "cycle-3", "34.0.7")["not-applicable"]
      .length,
    1,
  );
  assert.equal(
    verification(dataset.details.F3, "cycle-3", "34.0.7")["missing-result"]
      .length,
    0,
  );
});
test("unknown applicability and missing expected operations prevent evaluated cells", () => {
  const input = makeBaseline();
  const c = input.evaluationRounds.at(-1);
  c.plannedExecutions[0].auditScopes[0].applicability = "unknown";
  let dataset = report(baselineInputs(input));
  assert.equal(
    dataset.experiences.experiences[0].releases["33.0.12"].availability,
    "partial",
  );
  const execution = c.executions.find(
    (e) => e.testId === "B" && e.releaseId === "35.0.4",
  );
  execution.segments.find((s) => s.journeyId === "B").paths.pop();
  dataset = report(baselineInputs(input));
  assert.equal(
    dataset.experiences.experiences.find((e) => e.experienceId === "actions")
      .releases["35.0.4"].availability,
    "partial",
  );
});
test("failed primary attempt, fallback continuation and independently verified retry preserve all evidence", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const op = execution.segments[0].paths[0].operations[0];
  const primary = op.attempts[0];
  primary.outcome = "failed";
  const fallback = {
    ...primary,
    id: `${op.id}/attempt/fallback`,
    outcome: "passed",
    fallbackOf: primary.id,
    materialisationId: "synthetic-fallback",
  };
  op.attempts.push(fallback);
  const failed = execution.observations[0];
  // This is an independently verified post-return failure after fallback continuation.
  // The failed input attempt alone does not supply the focus verdict.
  op.outcome = "failed";
  failed.invokingAttemptId = fallback.id;
  const retry = JSON.parse(
    JSON.stringify(execution).replaceAll(execution.id, `${execution.id}/retry`),
  );
  retry.observations[0].outcome = "passed";
  input.evaluationRounds[0].executions.push(retry);
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(detail.summary.failureObservationCount, 6);
  assert.equal(
    detail.observations.filter((o) => o.outcome === "passed").length,
    7,
  );
  assert.ok(
    detail.paths.some((p) =>
      p.operations.some((o) =>
        o.attempts.some((a) => a.fallbackOf === primary.id),
      ),
    ),
  );
  assert.ok(
    detail.observations.some(
      (o) => o.invokingAttemptId === fallback.id && o.outcome === "failed",
    ),
  );
});
test("setup failures are excluded even when the subject is used by in-scope evaluations", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const plannedExecution = input.evaluationRounds[0].plannedExecutions.find(
    (s) => s.id === execution.plannedExecutionId,
  );
  for (const op of plannedExecution.operations) op.inScope = false;
  for (const op of execution.segments[0].paths[0].operations)
    op.inScope = false;
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(detail.summary.failureObservationCount, 5);
  assert.ok(!detail.observations.some((o) => o.executionId === execution.id));
});
test("focus attribution uses invoking and returning operations rather than another visited checkpoint", () => {
  const inputs = correlationInputs();
  const input = inputs.evaluations;
  const id = "urn:nextcloud:mock:unrelated-checkpoint";
  input.subjects.push({
    ...input.subjects[0],
    id,
    label: "Unrelated checkpoint",
    sourceIds: ["unrelated-checkpoint"],
  });
  inputs.experiences = structuredClone(inputs.experiences);
  inputs.experiences.experiences.push({
    id: "unrelated",
    label: "Unrelated experience",
    subjects: [id],
  });
  const execution = input.evaluationRounds[0].executions[0];
  const path = execution.segments[0].paths[0];
  const plannedExecution = input.evaluationRounds[0].plannedExecutions.find(
    (s) => s.id === execution.plannedExecutionId,
  );
  const op = {
    ...structuredClone(path.operations[1]),
    id: `${path.id}/unrelated`,
    planId: `${plannedExecution.id}/unrelated`,
    subjectId: id,
  };
  op.attempts[0].id = `${op.id}/attempt/primary`;
  path.operations.push(op);
  plannedExecution.operations.push({
    id: op.planId,
    subjectId: id,
    journeyId: execution.testId,
    inScope: true,
    kind: "transition",
  });
  execution.observations[0].operationIds.push(op.id);
  const dataset = report(inputs);
  assert.deepEqual(onlyDetail(dataset).summary.experienceIds, [
    "actions",
    "details",
  ]);
  assert.deepEqual(
    dataset.experiences.experiences.find((e) => e.experienceId === "unrelated")
      .releases["33.0.12"].findingIds,
    [],
  );
});
test("contradictory passing and failing evidence remains visible without a release verdict", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const retry = JSON.parse(
    JSON.stringify(execution).replaceAll(execution.id, `${execution.id}/retry`),
  );
  retry.observations[0].outcome = "passed";
  input.evaluationRounds[0].executions.push(retry);
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 6);
  assert.deepEqual(
    onlyDetail(dataset).verification.map((v) => [
      v.results.failed.length,
      v.results.passed.length,
    ]),
    [
      [4, 1],
      [2, 2],
      [0, 4],
    ],
  );
  assert.ok(
    !dataset.manifest.diagnostics.some((d) => d.code === "invalid-result"),
  );
});
test("scan completion without target evaluation is not passing evidence for a historical finding", () => {
  const input = makeBaseline();
  for (const execution of input.evaluationRounds.at(-1).executions)
    execution.observations = execution.observations.filter(
      (o) => !(o.type === "axe-node" && o.ruleId === "label"),
    );
  const dataset = report(baselineInputs(input));
  assert.equal(dataset.details.F1.summary.failureObservationCount, 0);
  assert.deepEqual(dataset.details.F1.summary.affectedReleases, []);
  assert.ok(
    dataset.details.F1.verification.every(
      (v) => Object.values(v.results).flat().length === 0,
    ),
  );
  assert.equal(
    dataset.details.F1.summary.lastEvaluatedRoundFinishedAt,
    "2026-12-10T09:00:00Z",
  );
});
test("runtime axe nodes need no fictional planned node check and duplicate interpreter views count once", () => {
  const input = makeBaseline();
  const execution = input.evaluationRounds.at(-1).executions[0];
  const node = execution.observations[0];
  const plan = input.evaluationRounds
    .at(-1)
    .plannedExecutions.find((p) => p.id === execution.plannedExecutionId);
  assert.deepEqual(plan.checks, []);
  assert.equal(plan.auditScopes.length, 1);
  execution.observations.push(structuredClone(node));
  const dataset = report(baselineInputs(input));
  assert.equal(dataset.details.F1.summary.failureObservationCount, 6);
  assert.equal(
    dataset.details.F1.observations.filter((o) => o.id === node.id).length,
    1,
  );
});
test("execution failure does not discard an earlier valid product failure", () => {
  const input = makeCorrelation();
  input.evaluationRounds[0].executions[0].outcome = "failed";
  assert.equal(
    onlyDetail(report(correlationInputs(input))).summary
      .failureObservationCount,
    6,
  );
});

test("retry passes retain earlier failures and do not inflate configured journey counts", () => {
  const input = makeCorrelation();
  const original = input.evaluationRounds[0].executions[0];
  const retry = JSON.parse(
    JSON.stringify(original).replaceAll(original.id, `${original.id}/retry`),
  );
  for (const obs of retry.observations) obs.outcome = "passed";
  input.evaluationRounds[0].executions.push(retry);
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 6);
  assert.equal(
    onlyDetail(dataset).observations.filter((o) => o.outcome === "passed")
      .length,
    7,
  );
  assert.ok(dataset.experiences.experiences.every((e) => e.journeyCount === 4));
});

test("not-applicable scope never becomes an evaluated clean zero", () => {
  const input = makeCorrelation();
  for (const plannedExecution of input.evaluationRounds[0].plannedExecutions)
    for (const check of plannedExecution.checks)
      check.applicability = "not-applicable";
  for (const obs of observations(input)) obs.outcome = "not-applicable";
  const dataset = report(correlationInputs(input));
  assert.equal(dataset.findings.findings.length, 0);
  assert.ok(
    dataset.experiences.experiences.every((e) =>
      Object.values(e.releases).every(
        (cell) =>
          cell.availability === "not-evaluated" &&
          cell.findingCount === null &&
          cell.reasons.includes("no-applicable-checks"),
      ),
    ),
  );
});

test("unknown occurrence attribution marks the possible affected cells partial without inventing membership", () => {
  const input = makeCorrelation();
  const execution = input.evaluationRounds[0].executions[0];
  const check = input.evaluationRounds[0].plannedExecutions.find(
    (p) => p.id === execution.plannedExecutionId,
  ).checks[0];
  delete check.targetOperationId;
  delete check.returningOperationId;
  delete check.source.target;
  for (const field of [
    "targetOperationId",
    "invokingOperationId",
    "returningOperationId",
  ])
    delete execution.observations[0][field];
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 5);
  assert.ok(
    dataset.experiences.experiences.every(
      (e) => e.releases["33.0.12"].availability === "partial",
    ),
  );
  const diagnostic = dataset.manifest.diagnostics.find(
    (d) => d.code === "unattributed-observation",
  );
  assert.deepEqual(diagnostic.record.experienceIds, []);
  assert.deepEqual(diagnostic.experienceIds, ["actions", "details"]);
});

test("a result recorded at an unreached checkpoint is diagnosed instead of counted", () => {
  const input = makeCorrelation();
  const checkpoint =
    input.evaluationRounds[0].executions[0].segments[0].paths[0].operations.find(
      (op) => op.kind === "state",
    );
  checkpoint.outcome = "not-executed";
  checkpoint.attempts = [];
  delete checkpoint.modalityId;
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 5);
  assert.ok(
    dataset.manifest.diagnostics.some((d) => d.code === "invalid-result"),
  );
  assert.equal(
    onlyDetail(dataset).verification[0].results["not-executed"].length,
    1,
  );
});

test("missing evidence assets are explicitly unavailable while the evaluation remains factual", () => {
  const input = makeCorrelation();
  input.evidenceAssets = [];
  const dataset = report(correlationInputs(input));
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 6);
  assert.deepEqual(dataset.evidence, []);
  assert.ok(
    onlyDetail(dataset).observations.every((o) =>
      o.evidence.every((e) => e.availability === "unavailable"),
    ),
  );
  assert.ok(
    dataset.manifest.diagnostics.some((d) => d.code === "evidence-unavailable"),
  );
});

test("axe attribution accepts semantic control membership and excludes an unrelated checkpoint", () => {
  const inputs = baselineInputs();
  inputs.experiences.experiences.push(
    {
      id: "selection",
      label: "Selection control",
      subjects: ["urn:nextcloud:mock:selection-control"],
    },
    {
      id: "other-checkpoint",
      label: "Other checkpoint",
      subjects: ["urn:nextcloud:mock:b2"],
    },
  );
  const execution = inputs.evaluations.evaluationRounds.at(-1).executions[0];
  const path = execution.segments.find((s) => s.journeyId === "A").paths[0];
  const checkpoint = path.operations[1];
  execution.observations[0].checkpointOperationId = checkpoint.id;
  execution.observations[0].operationIds.push(checkpoint.id);
  execution.auditCaptures[0].operationId = checkpoint.id;
  inputs.evaluations.evaluationRounds
    .at(-1)
    .plannedExecutions.find(
      (plan) => plan.id === execution.plannedExecutionId,
    ).auditScopes[0].operationIds = [checkpoint.planId];
  const dataset = report(inputs);
  const control = dataset.experiences.experiences.find(
    (e) => e.experienceId === "selection",
  );
  assert.deepEqual(control.journeyIds, ["A"]);
  assert.ok(
    Object.values(control.releases).every(
      (cell) =>
        cell.availability === "evaluated" && cell.findingIds[0] === "F1",
    ),
  );
  assert.deepEqual(
    dataset.experiences.experiences.find(
      (e) => e.experienceId === "other-checkpoint",
    ).releases["33.0.12"].findingIds,
    [],
  );
});
