import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEvaluation, resolveExperienceMembership } from "../dist/normalize.js";
import { selectEvaluation } from "../dist/selection.js";
import { buildExecutionView } from "../dist/execution-view.js";
import { resolveObservations } from "../dist/observations.js";
import { availabilityFactsByCell, evaluateAvailabilityCell } from "../dist/experiences.js";
import { makeCorrelation } from "./fixtures/correlation.mjs";
import { correlationInputs, selection } from "./helpers.mjs";

function completeCell() {
  const slot = makeCorrelation().cycles[0].slots[0];
  return {
    planned: [{
      slot: { id: slot.id, expectationsKnown: slot.expectationsKnown },
      operations: slot.operations, checks: slot.checks,
    }],
    reached: {
      slotIds: new Set([slot.id]),
      operationIds: new Set(slot.operations.map(({ id }) => id)),
    },
    verified: { checkIds: new Set(slot.checks.map(({ id }) => id)), hasUsableResult: true },
    diagnosticCodes: [],
  };
}

for (const [name, change, expected] of [
  ["complete usable evidence", () => {}, { availability: "evaluated", reasons: [] }],
  ["satisfied checks without cell attribution", (cell) => {
    cell.verified.hasUsableResult = false;
  }, { availability: "not-evaluated", reasons: [] }],
  ["missing execution", (cell) => {
    cell.reached.slotIds.clear();
    cell.reached.operationIds.clear();
    cell.verified.checkIds.clear();
    cell.verified.hasUsableResult = false;
  }, {
    availability: "not-evaluated",
    reasons: ["missing-execution", "operation-not-reached", "verification-gap"],
  }],
  ["unreached planned operations", (cell) => {
    cell.reached.operationIds.clear();
  }, { availability: "partial", reasons: ["operation-not-reached"] }],
  ["reached checks without usable results", (cell) => {
    cell.verified.checkIds.clear();
    cell.verified.hasUsableResult = false;
  }, { availability: "not-evaluated", reasons: ["verification-gap"] }],
  ["verification gaps alongside usable evidence", (cell) => {
    cell.verified.checkIds.clear();
  }, { availability: "partial", reasons: ["verification-gap"] }],
  ["unknown scope and applicability", (cell) => {
    cell.planned[0].slot.expectationsKnown = false;
    cell.planned[0].checks[0].applicability = "unknown";
  }, { availability: "partial", reasons: ["unknown-applicability", "unknown-planned-scope"] }],
  ["not applicable scope", (cell) => {
    cell.planned[0].checks[0].applicability = "not-applicable";
    cell.verified.checkIds.clear();
    cell.verified.hasUsableResult = false;
  }, { availability: "not-evaluated", reasons: ["no-applicable-checks"] }],
  ["unplanned scope", (cell) => {
    cell.planned = [];
    cell.verified.hasUsableResult = false;
  }, { availability: "not-evaluated", reasons: ["no-applicable-checks", "not-planned"] }],
  ["scoped diagnostics with duplicate reasons", (cell) => {
    cell.diagnosticCodes = ["uncorrelated-failure", "invalid-result", "uncorrelated-failure"];
  }, { availability: "partial", reasons: ["invalid-result", "uncorrelated-failure"] }],
]) {
  test(`cell availability: ${name}`, () => {
    const cell = completeCell();
    change(cell);
    const before = structuredClone(cell);
    assert.deepEqual(evaluateAvailabilityCell(cell), expected);
    assert.deepEqual(cell, before);
  });
}

function availabilityFixture({ subsequent = false, cycleId } = {}) {
  const inputs = correlationInputs(makeCorrelation({ subsequent }));
  const { evaluations, methods, subjects } = normalizeEvaluation(inputs.evaluations);
  const membership = resolveExperienceMembership(inputs.experiences, subjects);
  const selected = selectEvaluation(evaluations, { ...selection, ...(cycleId ? { cycleId } : {}) });
  const view = buildExecutionView(selected);
  const attribution = { methods, experienceIds: membership.experienceIds };
  const axes = { catalogue: membership.catalogue.experiences, releaseIds: selected.releaseIds };
  const resolved = resolveObservations(
    view.executions, { operations: view.operations, paths: view.paths }, attribution, selected,
  );
  return { view, attribution, axes, resolved };
}

test("execution views retain only selected history and preserve ordered traces", () => {
  const { view } = availabilityFixture({ subsequent: true, cycleId: "correlation-1" });
  assert.equal(view.current.cycleId, "correlation-1");
  assert.equal(view.plans.length, 12);
  assert.equal(view.executions.length, 12);
  assert.equal(view.operations.size, 24);
  assert.equal(view.checks.size, 12);
  assert.equal(view.paths.size, 12);
  assert.ok([...view.operations.values()].every(({ cycle }) => cycle.id === "correlation-1"));
  for (const trace of view.paths.values())
    assert.deepEqual(trace.operations.map(({ subjectId }) => subjectId), [
      "urn:nextcloud:mock:open-settings", "urn:nextcloud:mock:close-settings",
    ]);
});

test("cell facts distinguish check satisfaction from usable manifestation attribution", () => {
  const { view, attribution, axes, resolved } = availabilityFixture();
  const observation = resolved.observations.find(({ record }) => record.releaseId === "33.0.12");
  const slot = view.current.slots.find(({ id }) => id === observation.record.slotId);
  const facts = availabilityFactsByCell({
    current: { ...view.current, slots: [slot] },
    observations: [{ ...observation, record: { ...observation.record, experienceIds: ["actions"] } }],
    diagnostics: [],
  }, axes, attribution);
  const actions = facts.get("actions").get("33.0.12");
  const details = facts.get("details").get("33.0.12");
  assert.deepEqual([...details.reached.slotIds], [slot.id]);
  assert.equal(details.reached.operationIds.size, 1);
  assert.deepEqual([...details.verified.checkIds], [observation.record.checkId]);
  assert.equal(details.verified.hasUsableResult, false);
  assert.equal(actions.verified.hasUsableResult, true);
  assert.deepEqual(evaluateAvailabilityCell(actions), { availability: "evaluated", reasons: [] });
  assert.deepEqual(evaluateAvailabilityCell(details), { availability: "not-evaluated", reasons: [] });
  assert.strictEqual(details.planned[0].checks[0], slot.checks[0]);
});

test("availability fact construction excludes historical results and scopes diagnostic codes", () => {
  const { view, attribution, axes, resolved } = availabilityFixture({ subsequent: true });
  const facts = availabilityFactsByCell({
    current: view.current,
    observations: resolved.observations.filter(({ record }) => record.cycleId === "correlation-1"),
    diagnostics: [
      { code: "invalid-result", cycleId: "correlation-1", releaseId: "33.0.12", experienceIds: ["actions"] },
      { code: "uncorrelated-failure", cycleId: "correlation-2", releaseId: "34.0.7", experienceIds: ["details"] },
      { code: "contradictory-results", cycleId: "correlation-2", releaseId: "33.0.12", experienceIds: ["actions"] },
    ],
  }, axes, attribution);
  const actions33 = facts.get("actions").get("33.0.12");
  assert.equal(actions33.verified.hasUsableResult, false);
  assert.equal(actions33.verified.checkIds.size, 0);
  assert.deepEqual(actions33.diagnosticCodes, []);
  assert.deepEqual(facts.get("details").get("34.0.7").diagnosticCodes, ["uncorrelated-failure"]);
  assert.deepEqual(facts.get("actions").get("34.0.7").diagnosticCodes, []);
  assert.deepEqual(facts.get("details").get("35.0.4").diagnosticCodes, []);
  assert.deepEqual(evaluateAvailabilityCell(actions33), {
    availability: "not-evaluated", reasons: ["verification-gap"],
  });
});

test("unverifiable actual results supply neither verified checks nor usable cells", () => {
  const { view, attribution, axes, resolved } = availabilityFixture();
  const facts = availabilityFactsByCell({
    current: view.current,
    observations: resolved.observations.map(({ record, candidate }) => ({
      candidate, record: { ...record, outcome: "unverifiable" },
    })),
    diagnostics: [],
  }, axes, attribution);
  for (const releases of facts.values())
    for (const cell of releases.values()) {
      assert.equal(cell.verified.checkIds.size, 0);
      assert.equal(cell.verified.hasUsableResult, false);
      assert.deepEqual(evaluateAvailabilityCell(cell), {
        availability: "not-evaluated", reasons: ["verification-gap"],
      });
    }
});
