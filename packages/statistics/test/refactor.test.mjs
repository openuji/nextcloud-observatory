import test from "node:test";
import assert from "node:assert/strict";
import { generate } from "../dist/index.js";
import {
  normalizeEvaluation,
  resolveExperienceMembership,
  actualCheckOperations,
} from "../dist/normalize.js";
import { selectEvaluation } from "../dist/selection.js";
import { buildExecutionView } from "../dist/execution-view.js";
import { resolveObservations } from "../dist/observations.js";
import {
  actualVerifications,
  plannedVerificationGaps,
} from "../dist/verification.js";
import {
  identifyFindings,
  projectFindingSummaries,
  projectFindingDetails,
} from "../dist/findings.js";
import {
  experienceFindingMemberships,
  experienceAvailability,
  experienceJourneys,
  projectExperiences,
} from "../dist/experiences.js";
import { finalizeDataset, resolveDatasetEvidence } from "../dist/dataset.js";
import { makeCorrelation } from "./fixtures/correlation.mjs";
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

// Test boundary only: no issue inputs or published projections are needed.
function resolveFacts({ evaluations, experiences }, requested = {}) {
  const evaluation = freezeFacts(normalizeEvaluation(evaluations));
  const membership = freezeFacts(
    resolveExperienceMembership(experiences, evaluation.subjects),
  );
  const selected = freezeFacts(
    selectEvaluation(evaluation.evaluations, { ...selection, ...requested }),
  );
  const facts = freezeFacts(buildExecutionView(selected));
  const provenance = { operations: facts.operations, paths: facts.paths };
  const attribution = freezeFacts({ experienceIds: membership.experienceIds });
  const axes = freezeFacts({
    catalogue: membership.catalogue.experiences,
    releaseIds: selected.releaseIds,
  });
  const resolved = freezeFacts(
    resolveObservations(facts.executions, provenance, attribution, selected),
  );
  const planned = freezeFacts(
    plannedVerificationGaps(
      { plans: facts.plans, executions: facts.executions },
      resolved.observations,
      {
        ...provenance,
        operationsByExecutionPlan: facts.operationsByExecutionPlan,
      },
      attribution,
      selected.productId,
    ),
  );
  return { evaluation, attribution, axes, selected, facts, resolved, planned };
}

test("frozen source facts retain the reviewed v2 baseline and correlation content revisions", () => {
  // V2 outputs reviewed against independent baseline/correlation assertions, including evidence.
  // Prior v1 revisions were r-db62b67411685ee4f2b9b415b3318bbb8488c8d864f510cbce06c33bfb9022ba
  // and r-e6d8ab15b7758d308b885dc3ec8616660c002a8b648a6ece49a0b6aa9d3aaf6e.
  for (const [inputs, revision] of [
    [
      baselineInputs(),
      "r-2673be4d7f6bec158ee07303beeb850508f0e38beed7a829c39ea17a9521d1c8",
    ],
    [
      correlationInputs(),
      "r-ebf22e825e8e8ee7bfb06cfee66d8eb3e94dec08a5fed664fe43d5c81aed7eee",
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
  const { evaluation, attribution, axes, selected, facts, resolved, planned } =
    resolveFacts(freezeFacts(correlationInputs()));
  const findings = freezeFacts(
    identifyFindings(resolved.observations, evaluation.aliasKeys),
  );
  const current = resolved.observations.filter(
    ({ record }) => record.evaluationRoundId === selected.current.id,
  );
  const memberships = experienceFindingMemberships(
    current,
    findings.identities,
  );
  const availability = experienceAvailability(
    {
      current: facts.current,
      observations: current,
      diagnostics: [...resolved.diagnostics, ...planned.diagnostics],
    },
    axes,
    attribution,
  );
  const journeys = experienceJourneys(facts.current, attribution);
  const rows = projectExperiences(axes, {
    findings: memberships,
    availability,
    journeys,
  });
  // The matrix already exists; summaries and details have not been constructed.
  const summaries = projectFindingSummaries(
    findings.groups,
    selected,
    new Map(),
    { subjects: evaluation.subjects.subjects },
  );
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].failureObservationCount, 6);
  assert.equal(resolved.observations.length, 12);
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
    [1, "missing-result"],
  ]) {
    const inputs = correlationInputs();
    const execution = inputs.evaluations.evaluationRounds[0].executions[0];
    const path = execution.segments[0].paths[0];
    const unambiguousId = path.operations[1 - repeatedIndex].id;
    const duplicate = structuredClone(path.operations[repeatedIndex]);
    duplicate.id += "/repeat";
    for (const attempt of duplicate.attempts) attempt.id += "/repeat";
    path.operations.push(duplicate);
    execution.observations = [];

    const { facts } = resolveFacts(inputs);
    const check = facts.plans.find(
      ({ plannedExecution }) =>
        plannedExecution.id === execution.plannedExecutionId,
    ).plannedExecution.checks[0];
    const actual = actualCheckOperations(
      check,
      facts.operationsByExecutionPlan.get(execution.id),
    );
    assert.equal(
      actual[
        repeatedIndex === 0 ? "invokingOperationId" : "returningOperationId"
      ],
      undefined,
    );
    const detail = onlyDetail(report(inputs));
    const refs = detail.verification.find(
      (verification) => verification.releaseId === "33.0.12",
    ).results[outcome];
    assert.equal(refs.length, 1);
    assert.deepEqual(
      refs[0].operationIds,
      [
        unambiguousId,
        path.operations.find((op) => op.kind === "state").id,
      ].sort(),
    );
    assert.equal(refs[0].plannedOperations.length, 3);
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

test("finding summaries run independently and details reuse each summary exactly", () => {
  const { evaluation, selected, facts, resolved, planned } =
    resolveFacts(correlationInputs());
  const { groups } = freezeFacts(
    identifyFindings(resolved.observations, evaluation.aliasKeys),
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].observations.length, 12);
  assert.equal(groups[0].failures.length, 6);
  const definitions = { subjects: evaluation.subjects.subjects };
  const summaries = freezeFacts(
    projectFindingSummaries(groups, selected, new Map(), definitions),
  );
  assert.equal(summaries[0].failureObservationCount, 6);
  assert.deepEqual(summaries[0].affectedReleases, ["33.0.12", "34.0.7"]);
  const actual = actualVerifications(resolved.observations, facts.checks);
  const details = projectFindingDetails(
    groups,
    summaries,
    {
      verifications: [...actual, ...planned.gaps],
      paths: facts.paths,
      issues: new Map(),
    },
    selected,
    definitions,
  );
  assert.strictEqual(details[summaries[0].id].summary, summaries[0]);
  assert.deepEqual(
    details[summaries[0].id].verification.map(({ results }) => [
      results.failed.length,
      results.passed.length,
    ]),
    [
      [4, 0],
      [2, 2],
      [0, 4],
    ],
  );
  assert.ok(
    details[summaries[0].id].observations.every(
      (record) => !("subject" in record),
    ),
  );
});

test("actual results and planned gaps keep distinct provenance before finding projection", () => {
  const inputs = correlationInputs();
  const removed = inputs.evaluations.evaluationRounds[0].executions.shift();
  const reached = inputs.evaluations.evaluationRounds[0].executions[0];
  const missingResult = reached.observations.pop();
  const { evaluation, facts, resolved, planned } = resolveFacts(inputs);
  assert.equal(resolved.observations.length, 10);
  assert.equal(
    actualVerifications(resolved.observations, facts.checks).length,
    10,
  );
  assert.equal(planned.gaps.length, 2);
  const missingExecution = planned.gaps.find(
    ({ ref }) => ref.executionId === null,
  );
  assert.equal(missingExecution.outcome, "not-executed");
  assert.equal(
    missingExecution.ref.plannedExecutionId,
    removed.plannedExecutionId,
  );
  assert.deepEqual(missingExecution.ref.operationIds, []);
  assert.deepEqual(missingExecution.ref.pathIds, []);
  const reachedGap = planned.gaps.find(
    ({ ref }) => ref.executionId === reached.id,
  );
  assert.equal(reachedGap.outcome, "missing-result");
  assert.equal(reachedGap.ref.checkId, missingResult.checkId);
  assert.equal(reachedGap.ref.plannedCheck.id, missingResult.checkId);
  assert.ok(reachedGap.ref.pathIds.length);
  assert.ok(planned.gaps.every(({ ref }) => ref.observationId === undefined));
  assert.deepEqual(planned.diagnostics.map(({ code }) => code).sort(), [
    "missing-execution",
    "missing-result",
  ]);
  const { groups } = identifyFindings(
    resolved.observations,
    evaluation.aliasKeys,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].observations.length, 10);
});

test("unknown actual modality stays an actual failure without a finding membership or invented gap", () => {
  const inputs = correlationInputs();
  for (const execution of inputs.evaluations.evaluationRounds[0].executions)
    for (const operation of execution.segments[0].paths[0].operations) {
      delete operation.modalityId;
      for (const attempt of operation.attempts) delete attempt.modalityId;
    }
  const { evaluation, attribution, axes, selected, facts, resolved, planned } =
    resolveFacts(inputs);
  assert.equal(
    resolved.observations.filter(({ record }) => record.outcome === "failed")
      .length,
    6,
  );
  assert.ok(
    resolved.observations.every(({ subject }) => subject === undefined),
  );
  const actual = actualVerifications(resolved.observations, facts.checks);
  assert.equal(actual.length, 12);
  assert.equal(actual.filter(({ outcome }) => outcome === "failed").length, 6);
  assert.ok(
    actual.every(
      ({ findingSubjectKey, ref }) =>
        findingSubjectKey === undefined && ref.observationId,
    ),
  );
  assert.deepEqual(planned.gaps, []);
  const findings = identifyFindings(
    resolved.observations,
    evaluation.aliasKeys,
  );
  assert.deepEqual(findings.groups, []);
  const memberships = experienceFindingMemberships(
    resolved.observations,
    findings.identities,
  );
  assert.equal(memberships.size, 0);
  const availability = experienceAvailability(
    {
      current: facts.current,
      observations: resolved.observations,
      diagnostics: resolved.diagnostics,
    },
    axes,
    attribution,
  );
  assert.deepEqual(availability.get("actions").get("33.0.12"), {
    availability: "partial",
    reasons: ["uncorrelated-failure"],
  });
  assert.deepEqual(availability.get("actions").get("35.0.4"), {
    availability: "evaluated",
    reasons: [],
  });
});

test("historical identities remain available while only current manifestations enter matrix membership", () => {
  const inputs = correlationInputs(makeCorrelation({ subsequent: true }));
  // On 34, only failures have the invoking role in scope. Passing evidence and
  // historical failures still visit both experiences, but cannot supply membership.
  const round = inputs.evaluations.evaluationRounds[1];
  for (const execution of round.executions) {
    if (
      execution.releaseId !== "34.0.7" ||
      execution.observations[0].outcome !== "failed"
    )
      continue;
    for (const operation of execution.segments[0].paths[0].operations)
      operation.inScope = operation.subjectId.endsWith("open-settings");
    for (const operation of round.plannedExecutions.find(
      (plannedExecution) =>
        plannedExecution.id === execution.plannedExecutionId,
    ).operations)
      operation.inScope = operation.subjectId.endsWith("open-settings");
  }
  const { evaluation, selected, resolved } = resolveFacts(inputs);
  const findings = identifyFindings(
    resolved.observations,
    evaluation.aliasKeys,
  );
  assert.equal(findings.groups.length, 1);
  assert.equal(findings.groups[0].observations.length, 24);
  const current = resolved.observations.filter(
    ({ record }) => record.evaluationRoundId === selected.current.id,
  );
  const memberships = experienceFindingMemberships(
    current,
    findings.identities,
  );
  assert.deepEqual(memberships.get("actions").get("33.0.12"), [
    findings.groups[0].id,
  ]);
  assert.deepEqual(memberships.get("details").get("33.0.12"), [
    findings.groups[0].id,
  ]);
  assert.deepEqual(memberships.get("actions").get("34.0.7"), [
    findings.groups[0].id,
  ]);
  assert.equal(memberships.get("details").has("34.0.7"), false);
  assert.equal(memberships.get("actions").has("35.0.4"), false);
  const passing = current.map(({ record, subject }) => ({
    subject,
    record: { ...record, outcome: "passed" },
  }));
  assert.equal(
    experienceFindingMemberships(passing, findings.identities).size,
    0,
  );
  assert.equal(findings.identities.size, 1);
});

test("identity grouping rejects colliding aliases before rendering any finding document", () => {
  const inputs = correlationInputs();
  const returning =
    inputs.evaluations.evaluationRounds[0].executions[0].segments[0].paths[0]
      .operations[1];
  returning.modalityId = "touch";
  returning.attempts[0].modalityId = "touch";
  const { resolved } = resolveFacts(inputs);
  const { groups } = identifyFindings(resolved.observations, new Map());
  assert.equal(groups.length, 2);
  assert.throws(
    () =>
      identifyFindings(
        resolved.observations,
        new Map([[groups[0].findingSubjectKey, groups[1].id]]),
      ),
    /Finding ID collision/,
  );
  assert.throws(
    () =>
      identifyFindings(
        resolved.observations,
        new Map([[groups[0].findingSubjectKey, "constructor"]]),
      ),
    /Finding ID collision/,
  );
  const passed = resolved.observations.filter(
    ({ record }) => record.outcome === "passed",
  );
  assert.deepEqual(identifyFindings(passed, new Map()).groups, []);
});

test("normalization validates references and immutable identities outside the selected history", () => {
  const inputs = correlationInputs(makeCorrelation({ subsequent: true }));
  inputs.evaluations.evaluationRounds[1].executions[0].observations[0].operationIds.push(
    "mock:absent",
  );
  assert.throws(
    () => resolveFacts(inputs, { evaluationRoundId: "correlation-1" }),
    /Dangling observation operation/,
  );
  const conflict = correlationInputs(makeCorrelation({ subsequent: true }));
  conflict.evaluations.evaluationRounds[1].executions[0].id =
    conflict.evaluations.evaluationRounds[0].executions[0].id;
  assert.throws(
    () => resolveFacts(conflict, { evaluationRoundId: "correlation-1" }),
    /Conflicting immutable identity/,
  );
});

test("an uncorrelated planned gap retains its obligation without creating an observation or finding", () => {
  const inputs = correlationInputs();
  const execution = inputs.evaluations.evaluationRounds[0].executions.shift();
  const plannedExecution =
    inputs.evaluations.evaluationRounds[0].plannedExecutions.find(
      (plannedExecution) =>
        plannedExecution.id === execution.plannedExecutionId,
    );
  delete plannedExecution.checks[0].intendedInvokingModalityId;
  delete plannedExecution.checks[0].intendedReturningModalityId;
  const { evaluation, resolved, planned } = resolveFacts(inputs);
  assert.equal(resolved.observations.length, 11);
  assert.equal(planned.gaps.length, 1);
  assert.equal(planned.gaps[0].findingSubjectKey, undefined);
  assert.equal(planned.gaps[0].outcome, "not-executed");
  assert.equal(planned.gaps[0].ref.observationId, undefined);
  assert.equal(
    planned.gaps[0].ref.plannedCheck.id,
    plannedExecution.checks[0].id,
  );
  assert.equal(planned.gaps[0].ref.executionId, null);
  const { groups } = identifyFindings(
    resolved.observations,
    evaluation.aliasKeys,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].failures.length, 5);
});

test("both canonical v2 revisions repeat and survive shuffled unordered input", () => {
  for (const inputs of [baselineInputs(), correlationInputs()]) {
    const expected = generate(inputs, selection);
    assert.deepEqual(generate(inputs, selection), expected);
    const shuffled = structuredClone(inputs);
    shuffled.evaluations.subjects.reverse();
    shuffled.evaluations.subjectAliases.reverse();
    shuffled.evaluations.findingAliases.reverse();
    shuffled.evaluations.evidenceAssets.reverse();
    shuffled.evaluations.evaluationRounds.reverse();
    for (const round of shuffled.evaluations.evaluationRounds) {
      round.plannedExecutions.reverse();
      round.executions.reverse();
      for (const plan of round.plannedExecutions) {
        plan.operations.reverse();
        plan.checks.reverse();
        plan.auditScopes.reverse();
      }
      for (const execution of round.executions) {
        execution.segments.reverse();
        execution.observations.reverse();
        execution.auditCaptures.reverse();
        for (const segment of execution.segments) segment.paths.reverse();
      }
    }
    assert.deepEqual(generate(shuffled, selection), expected);
  }
});
