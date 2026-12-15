import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEvaluation,
  resolveExperienceMembership,
} from "../dist/normalize.js";
import { selectEvaluation } from "../dist/selection.js";
import { buildExecutionView } from "../dist/execution-view.js";
import { resolveObservations } from "../dist/observations.js";
import {
  availabilityFactsByCell,
  evaluateAvailabilityCell,
} from "../dist/experiences.js";
import { makeCorrelation } from "./fixtures/correlation.mjs";
import { correlationInputs, selection } from "./helpers.mjs";

function completeCell() {
  const plannedExecution =
    makeCorrelation().evaluationRounds[0].plannedExecutions[0];
  return {
    planned: [
      {
        plannedExecution: {
          id: plannedExecution.id,
          expectationsKnown: plannedExecution.expectationsKnown,
        },
        operations: plannedExecution.operations,
        checks: plannedExecution.checks,
        auditScopes: [],
      },
    ],
    reached: {
      plannedExecutionIds: new Set([plannedExecution.id]),
      operationIds: new Set(plannedExecution.operations.map(({ id }) => id)),
    },
    verified: {
      checkIds: new Set(plannedExecution.checks.map(({ id }) => id)),
      completedAuditScopeIds: new Set(),
      hasUsableResult: true,
    },
    diagnosticCodes: [],
  };
}

for (const [name, change, expected] of [
  [
    "complete usable evidence",
    () => {},
    { availability: "evaluated", reasons: [] },
  ],
  [
    "satisfied checks without cell attribution",
    (cell) => {
      cell.verified.hasUsableResult = false;
    },
    { availability: "not-evaluated", reasons: [] },
  ],
  [
    "missing execution",
    (cell) => {
      cell.reached.plannedExecutionIds.clear();
      cell.reached.operationIds.clear();
      cell.verified.checkIds.clear();
      cell.verified.hasUsableResult = false;
    },
    {
      availability: "not-evaluated",
      reasons: [
        "missing-execution",
        "operation-not-reached",
        "verification-gap",
      ],
    },
  ],
  [
    "unreached planned operations",
    (cell) => {
      cell.reached.operationIds.clear();
    },
    { availability: "partial", reasons: ["operation-not-reached"] },
  ],
  [
    "reached checks without usable results",
    (cell) => {
      cell.verified.checkIds.clear();
      cell.verified.hasUsableResult = false;
    },
    { availability: "not-evaluated", reasons: ["verification-gap"] },
  ],
  [
    "verification gaps alongside usable evidence",
    (cell) => {
      cell.verified.checkIds.clear();
    },
    { availability: "partial", reasons: ["verification-gap"] },
  ],
  [
    "unknown scope and applicability",
    (cell) => {
      cell.planned[0].plannedExecution.expectationsKnown = false;
      cell.planned[0].checks[0].applicability = "unknown";
    },
    {
      availability: "partial",
      reasons: ["unknown-applicability", "unknown-planned-scope"],
    },
  ],
  [
    "not applicable scope",
    (cell) => {
      cell.planned[0].checks[0].applicability = "not-applicable";
      cell.verified.checkIds.clear();
      cell.verified.hasUsableResult = false;
    },
    { availability: "not-evaluated", reasons: ["no-applicable-checks"] },
  ],
  [
    "unplanned scope",
    (cell) => {
      cell.planned = [];
      cell.verified.hasUsableResult = false;
    },
    {
      availability: "not-evaluated",
      reasons: ["no-applicable-checks", "not-planned"],
    },
  ],
  [
    "scoped diagnostics with duplicate reasons",
    (cell) => {
      cell.diagnosticCodes = [
        "uncorrelated-failure",
        "invalid-result",
        "uncorrelated-failure",
      ];
    },
    {
      availability: "partial",
      reasons: ["invalid-result", "uncorrelated-failure"],
    },
  ],
]) {
  test(`cell availability: ${name}`, () => {
    const cell = completeCell();
    change(cell);
    const before = structuredClone(cell);
    assert.deepEqual(evaluateAvailabilityCell(cell), expected);
    assert.deepEqual(cell, before);
  });
}

function availabilityFixture({ subsequent = false, evaluationRoundId } = {}) {
  const inputs = correlationInputs(makeCorrelation({ subsequent }));
  const { evaluations, subjects } = normalizeEvaluation(inputs.evaluations);
  const membership = resolveExperienceMembership(inputs.experiences, subjects);
  const selected = selectEvaluation(evaluations, {
    ...selection,
    ...(evaluationRoundId ? { evaluationRoundId } : {}),
  });
  const view = buildExecutionView(selected);
  const attribution = { experienceIds: membership.experienceIds };
  const axes = {
    catalogue: membership.catalogue.experiences,
    releaseIds: selected.releaseIds,
  };
  const resolved = resolveObservations(
    view.executions,
    { operations: view.operations, paths: view.paths },
    attribution,
    selected,
  );
  return { view, attribution, axes, resolved };
}

test("execution views retain only selected history and preserve ordered traces", () => {
  const { view } = availabilityFixture({
    subsequent: true,
    evaluationRoundId: "correlation-1",
  });
  assert.equal(view.current.evaluationRoundId, "correlation-1");
  assert.equal(view.plans.length, 12);
  assert.equal(view.executions.length, 12);
  assert.equal(view.operations.size, 36);
  assert.equal(view.checks.size, 12);
  assert.equal(view.paths.size, 12);
  assert.ok(
    [...view.operations.values()].every(
      ({ round }) => round.id === "correlation-1",
    ),
  );
  for (const trace of view.paths.values())
    assert.deepEqual(
      trace.operations
        .filter((op) => op.kind === "transition")
        .map(({ subjectId }) => subjectId),
      ["urn:nextcloud:mock:open-settings", "urn:nextcloud:mock:close-settings"],
    );
});

test("cell facts distinguish check satisfaction from usable manifestation attribution", () => {
  const { view, attribution, axes, resolved } = availabilityFixture();
  const observation = resolved.observations.find(
    ({ record }) => record.releaseId === "33.0.12",
  );
  const plannedExecution = view.current.plannedExecutions.find(
    ({ id }) => id === observation.record.plannedExecutionId,
  );
  const facts = availabilityFactsByCell(
    {
      current: { ...view.current, plannedExecutions: [plannedExecution] },
      observations: [
        {
          ...observation,
          record: { ...observation.record, experienceIds: ["actions"] },
        },
      ],
      diagnostics: [],
    },
    axes,
    attribution,
  );
  const actions = facts.get("actions").get("33.0.12");
  const details = facts.get("details").get("33.0.12");
  assert.deepEqual(
    [...details.reached.plannedExecutionIds],
    [plannedExecution.id],
  );
  assert.equal(details.reached.operationIds.size, 1);
  assert.deepEqual(
    [...details.verified.checkIds],
    [observation.record.checkId],
  );
  assert.equal(details.verified.hasUsableResult, false);
  assert.equal(actions.verified.hasUsableResult, true);
  assert.deepEqual(evaluateAvailabilityCell(actions), {
    availability: "evaluated",
    reasons: [],
  });
  assert.deepEqual(evaluateAvailabilityCell(details), {
    availability: "not-evaluated",
    reasons: [],
  });
  assert.strictEqual(details.planned[0].checks[0], plannedExecution.checks[0]);
});

test("availability fact construction excludes historical results and scopes diagnostic codes", () => {
  const { view, attribution, axes, resolved } = availabilityFixture({
    subsequent: true,
  });
  const facts = availabilityFactsByCell(
    {
      current: view.current,
      observations: resolved.observations.filter(
        ({ record }) => record.evaluationRoundId === "correlation-1",
      ),
      diagnostics: [
        {
          code: "invalid-result",
          evaluationRoundId: "correlation-1",
          releaseId: "33.0.12",
          experienceIds: ["actions"],
        },
        {
          code: "uncorrelated-failure",
          evaluationRoundId: "correlation-2",
          releaseId: "34.0.7",
          experienceIds: ["details"],
        },
        {
          code: "contradictory-results",
          evaluationRoundId: "correlation-2",
          releaseId: "33.0.12",
          experienceIds: ["actions"],
        },
      ],
    },
    axes,
    attribution,
  );
  const actions33 = facts.get("actions").get("33.0.12");
  assert.equal(actions33.verified.hasUsableResult, false);
  assert.equal(actions33.verified.checkIds.size, 0);
  assert.deepEqual(actions33.diagnosticCodes, []);
  assert.deepEqual(facts.get("details").get("34.0.7").diagnosticCodes, [
    "uncorrelated-failure",
  ]);
  assert.deepEqual(facts.get("actions").get("34.0.7").diagnosticCodes, []);
  assert.deepEqual(facts.get("details").get("35.0.4").diagnosticCodes, []);
  assert.deepEqual(evaluateAvailabilityCell(actions33), {
    availability: "not-evaluated",
    reasons: ["verification-gap"],
  });
});

test("unverifiable actual results supply neither verified checks nor usable cells", () => {
  const { view, attribution, axes, resolved } = availabilityFixture();
  const facts = availabilityFactsByCell(
    {
      current: view.current,
      observations: resolved.observations.map(({ record, subject }) => ({
        subject,
        record: { ...record, outcome: "unverifiable" },
      })),
      diagnostics: [],
    },
    axes,
    attribution,
  );
  for (const releases of facts.values())
    for (const cell of releases.values()) {
      assert.equal(cell.verified.checkIds.size, 0);
      assert.equal(cell.verified.hasUsableResult, false);
      assert.deepEqual(evaluateAvailabilityCell(cell), {
        availability: "not-evaluated",
        reasons: ["verification-gap"],
      });
    }
});

test("an audit scope spanning two planned checkpoints requires both captures", () => {
  const cell = completeCell();
  const [first, second] = cell.planned[0].operations;
  const scope = {
    id: "source:planned-audit",
    observerKind: "axe",
    operationIds: [first.id, second.id],
    controlIds: [],
    applicability: "applicable",
  };
  cell.planned[0].auditScopes.push(scope);
  assert.deepEqual(evaluateAvailabilityCell(cell), {
    availability: "partial",
    reasons: ["verification-gap"],
  });
  cell.verified.completedAuditScopeIds.add(scope.id);
  assert.deepEqual(evaluateAvailabilityCell(cell), {
    availability: "evaluated",
    reasons: [],
  });
});
