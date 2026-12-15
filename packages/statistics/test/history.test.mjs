import test from "node:test";
import assert from "node:assert/strict";
import { round, addExecution } from "./fixtures/builders.mjs";
import { makeCorrelation } from "./fixtures/correlation.mjs";
import {
  baselineInputs,
  correlationInputs,
  onlyDetail,
  report,
} from "./helpers.mjs";

test("historical findings remain when current verification is omitted", () => {
  const input = makeCorrelation({ subsequent: true });
  for (const execution of input.evaluationRounds[1].executions)
    execution.observations = [];
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(detail.summary.failureObservationCount, 0);
  assert.deepEqual(detail.summary.affectedReleases, []);
  assert.deepEqual(detail.summary.currentExperienceIds, []);
  assert.deepEqual(detail.summary.experienceIds, ["actions", "details"]);
  assert.equal(
    detail.summary.lastFailureRoundFinishedAt,
    "2026-12-13T09:00:00Z",
  );
  assert.equal(
    detail.summary.lastEvaluatedRoundFinishedAt,
    "2026-12-13T09:00:00Z",
  );
  assert.ok(
    detail.verification.every((v) => v.results["missing-result"].length === 4),
  );
});
test("later repeated failure retains identity and factual dates without a lifecycle classifier", () => {
  const input = makeCorrelation({ subsequent: true });
  for (const execution of input.evaluationRounds[1].executions)
    for (const obs of execution.observations) obs.outcome = "passed";
  const c = round("correlation-3", "2026-12-15");
  input.evaluationRounds.push(c);
  addExecution(input, c, {
    release: "33.0.12",
    journey: "repeat",
    mode: "keyboard",
    actualModality: "keyboard",
    resolver: "custom",
    paths: [{ id: "repeated", subjects: ["open-settings", "close-settings"] }],
    checks: [
      {
        checkKind: "urn:openuji:check:focus-restore",
        path: "repeated",
        invoking: "open-settings",
        returning: "close-settings",
        outcome: "failed",
      },
    ],
  });
  const detail = onlyDetail(
    report(correlationInputs(input), { asOf: "2026-12-15T09:00:00Z" }),
  );
  assert.equal(
    detail.summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
  assert.equal(detail.summary.failureObservationCount, 1);
  assert.equal(
    detail.summary.firstFailureRoundFinishedAt,
    "2026-12-13T09:00:00Z",
  );
  assert.equal(
    detail.summary.lastFailureRoundFinishedAt,
    "2026-12-15T09:00:00Z",
  );
  assert.equal(
    detail.summary.lastEvaluatedRoundFinishedAt,
    "2026-12-15T09:00:00Z",
  );
  assert.ok(!("lifecycle" in detail));
});
test("actual unverifiable results advance last evaluated date without advancing last failure date", () => {
  const input = makeCorrelation({ subsequent: true });
  for (const execution of input.evaluationRounds[1].executions)
    for (const obs of execution.observations) obs.outcome = "unverifiable";
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(
    detail.summary.lastFailureRoundFinishedAt,
    "2026-12-13T09:00:00Z",
  );
  assert.equal(
    detail.summary.lastEvaluatedRoundFinishedAt,
    "2026-12-14T09:00:00Z",
  );
  assert.equal(detail.summary.failureObservationCount, 0);
});
test("issue snapshots are independently as-of bounded and closure never alters failures", () => {
  const inputs = structuredClone(baselineInputs());
  inputs.snapshots.push({
    url: "https://example.invalid/issues/101",
    status: "closed",
    observedAt: "2026-12-16T00:00:00Z",
    synthetic: true,
  });
  assert.equal(report(inputs).details.F1.summary.issues[0].status, "open");
  const earlier = report(inputs, {
    evaluationRoundId: "cycle-2",
    issueAsOf: "2026-12-10T20:00:00Z",
  });
  assert.equal(earlier.details.F3.summary.issues[0].status, "open");
  const closed = report(inputs, { evaluationRoundId: "cycle-2" });
  assert.equal(closed.details.F3.summary.issues[0].status, "closed");
  assert.equal(closed.details.F3.summary.failureObservationCount, 2);
  assert.deepEqual(closed.details.F3.summary.affectedReleases, [
    "33.0.12",
    "34.0.7",
  ]);
  assert.throws(
    () => report(inputs, { issueAsOf: "2026-12-16T00:00:00Z" }),
    /Issue as-of/,
  );
});
test("unknown, shared and multiple issue associations preserve independent finding identities", () => {
  const inputs = structuredClone(baselineInputs());
  inputs.issues.associations.push(
    { findingId: "F2", url: "https://example.invalid/issues/101" },
    { findingId: "F2", url: "https://example.invalid/issues/103" },
  );
  const dataset = report(inputs);
  assert.equal(dataset.findings.findings.length, 3);
  assert.deepEqual(
    dataset.details.F2.summary.issues.map((i) => [
      i.url,
      i.status,
      i.observedAt,
    ]),
    [
      ["https://example.invalid/issues/101", "open", "2026-12-10T18:00:00Z"],
      ["https://example.invalid/issues/103", "unknown", null],
    ],
  );
});
test("conflicting issue snapshots and mixed real/synthetic snapshots reject explicitly", () => {
  const inputs = structuredClone(baselineInputs());
  inputs.snapshots.push({ ...inputs.snapshots[0], status: "closed" });
  assert.throws(() => report(inputs), /Conflicting issue snapshot/);
  inputs.snapshots.pop();
  inputs.snapshots[0].synthetic = false;
  assert.throws(() => report(inputs), /Cannot mix synthetic and real/);
});
