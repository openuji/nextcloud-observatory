import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEvaluation } from "../dist/normalize.js";
import { generate, validateDataset } from "../dist/index.js";
import {
  sourceExcerpts,
  convertSourceExcerpts,
  focusKind,
} from "./fixtures/source-shaped.mjs";
import {
  baselineInputs,
  correlationInputs,
  onlyDetail,
  report,
} from "./helpers.mjs";
import { makeCorrelation } from "./fixtures/correlation.mjs";

const selection = { productId: "nextcloud", asOf: "2026-12-14T09:00:00Z" };
function sourceReport(source = sourceExcerpts()) {
  return report(convertSourceExcerpts(source));
}
function failingSource() {
  const source = sourceExcerpts();
  source.focus.checks[0].status = "failed";
  source.syntheticSupplements.focusOutcome = "failed";
  return source;
}
function focusDetail(dataset) {
  return Object.values(dataset.details).find(
    (detail) => "checkKind" in detail.findingSubject,
  );
}

test("source excerpts join planned kind, observer, exact checkpoint, return occurrence and input actions", () => {
  const inputs = convertSourceExcerpts(failingSource());
  const normalized = normalizeEvaluation(inputs.evaluations).evaluations;
  const result = normalized.evaluationRounds[0].executions[0].observations.find(
    (o) => o.type === "check-result",
  );
  assert.equal(result.checkKind, focusKind);
  assert.equal(result.rawResult.checkId, "check-17");
  assert.equal(result.checkSource.at, "op-state-after-return");
  assert.equal(result.checkSource.references.checkProvider, "focus/restore");
  assert.ok(result.returningOperationId.endsWith("op-return"));
  assert.ok(result.checkpointOperationId.endsWith("op-state-after-return"));
  const dataset = report(inputs);
  const detail = focusDetail(dataset);
  assert.deepEqual(detail.findingSubject, {
    version: 2,
    productId: "nextcloud",
    checkKind: focusKind,
    invokingTransitionId: "urn:model:open-settings",
    returningTransitionId: "urn:model:close-settings",
    invokingModalityId: "observability:keyboard",
    returningModalityId: "observability:pointer",
  });
  assert.equal(detail.summary.checkLabel, "Restore focus to opener");
  assert.equal(detail.observations[0].attempts.length, 2);
  assert.ok(
    detail.observations[0].materialisationRefs.includes(
      "urn:model:open-keyboard",
    ),
  );
  const axe = Object.values(dataset.details).find(
    (d) => d.summary.observerKind === "axe",
  );
  assert.equal(axe.summary.ruleId, "button-name");
  assert.deepEqual(axe.observations[0].targetSelectors, ["#settings"]);
  assert.equal(axe.observations[0].engineVersion, "synthetic-4");
  assert.equal(axe.observations[0].scanId, "page-state");
  assert.ok(axe.observations[0].evidence[0].href.endsWith("audit-1.axe.json"));
});

test("current raw focus failures stay unverifiable regardless of English message", () => {
  for (const message of [
    "Focus did not return to opener",
    "Cannot verify focus return",
    "unrelated text",
  ]) {
    const source = sourceExcerpts();
    Object.assign(source.focus.checks[0], { status: "failed", message });
    const dataset = sourceReport(source);
    assert.equal(focusDetail(dataset), undefined);
    const diagnostic = dataset.manifest.diagnostics.find(
      (d) => d.code === "unverifiable-source-result",
    );
    assert.equal(diagnostic.record.observation.outcome, "unverifiable");
    assert.equal(diagnostic.record.observation.rawResult.message, message);
  }
});

for (const [name, mutate, expected] of [
  [
    "observer authorization",
    (source) => {
      source.focus.id = "another-observer";
    },
    /Unauthorized check observer/,
  ],
  [
    "source execution association",
    (source) => {
      source.focus.checks[0].executionId = "other-execution";
    },
    /Conflicting source result association/,
  ],
  [
    "source check association",
    (source) => {
      source.focus.checks[0].checkId = "other-check";
    },
    /conflicting observation check/,
  ],
])
  test(`source join validates ${name}`, () => {
    const source = sourceExcerpts();
    mutate(source);
    assert.throws(() => sourceReport(source), expected);
  });

test("result metadata cannot change planned kind or target", () => {
  for (const mutate of [
    (obs) => {
      obs.checkKind = "urn:unsupported:kind";
    },
    (obs) => {
      obs.targetOperationId = obs.checkpointOperationId;
    },
  ]) {
    const inputs = convertSourceExcerpts(sourceExcerpts());
    mutate(
      inputs.evaluations.evaluationRounds[0].executions[0].observations[0],
    );
    assert.throws(
      () => report(inputs),
      /conflicting observation check|Conflicting check target/,
    );
  }
});

test("a checkpoint must be a state operation", () => {
  const source = sourceExcerpts();
  source.plan.checks[0].at = "op-return";
  assert.throws(() => sourceReport(source), /checkpoint must be a state/);
});

test("missing return occurrence never borrows intended modality or selects a matching edge", () => {
  const source = failingSource();
  delete source.syntheticSupplements.returningOperationId;
  const inputs = convertSourceExcerpts(source);
  inputs.evaluations.evaluationRounds[0].plannedExecutions[0].checks[0].intendedReturningModalityId =
    "observability:pointer";
  const dataset = report(inputs);
  assert.equal(focusDetail(dataset), undefined);
  const diagnostic = dataset.manifest.diagnostics.find(
    (d) => d.code === "uncorrelated-failure",
  );
  assert.equal(diagnostic.record.observation.returningModalityId, undefined);
  assert.equal(
    diagnostic.record.observation.invokingModalityId,
    "observability:keyboard",
  );
  assert.ok(
    dataset.manifest.diagnostics.some(
      (d) => d.code === "unknown-return-operation",
    ),
  );
});

test("repeated return edges are distinct occurrences and the explicit link selects the correct one", () => {
  const source = failingSource();
  source.plan.operations.unshift({
    ...structuredClone(source.plan.operations[1]),
    id: "earlier-return",
  });
  source.inputActions.push({
    ...source.inputActions[1],
    id: "earlier-action",
    operationId: "earlier-return",
    modalityId: "observability:keyboard",
  });
  source.syntheticSupplements.attemptActions["earlier-attempt"] = [
    "earlier-action",
  ];
  assert.equal(
    focusDetail(sourceReport(source)).findingSubject.returningModalityId,
    "observability:pointer",
  );
  const inputs = convertSourceExcerpts(source);
  const execution = inputs.evaluations.evaluationRounds[0].executions[0];
  const original = execution.segments[0].paths[0].operations.find((op) =>
    op.id.endsWith("/op-return"),
  );
  execution.segments[0].paths[0].operations.push({
    ...structuredClone(original),
    id: `${original.id}/duplicate`,
    attempts: [],
  });
  const dataset = report(inputs);
  assert.equal(focusDetail(dataset), undefined);
  assert.ok(
    dataset.manifest.diagnostics.some(
      (d) => d.code === "unknown-return-operation",
    ),
  );
});

test("source occurrence links cannot cross sessions", () => {
  const source = failingSource();
  source.plan.operations[1].source.references.sessionInstance = "2";
  assert.throws(() => sourceReport(source), /crosses session boundary/);
});

test("source-result identity deduplicates views and rejects conflicting verdicts", () => {
  const inputs = correlationInputs();
  const execution = inputs.evaluations.evaluationRounds[0].executions[0];
  const original = execution.observations[0];
  execution.observations.push({
    ...structuredClone(original),
    id: `${original.id}/duplicate-view`,
  });
  assert.equal(onlyDetail(report(inputs)).summary.failureObservationCount, 6);
  execution.observations[1].outcome = "passed";
  assert.throws(() => report(inputs), /Conflicting source result identity/);
});

test("provider names, resolver policies, labels and versions do not change finding identity", () => {
  const inputs = correlationInputs();
  const expected = onlyDetail(report(inputs)).summary.id;
  for (const plan of inputs.evaluations.evaluationRounds[0].plannedExecutions) {
    plan.checks[0].source.references.checkProvider = "another/provider";
    plan.checks[0].source.references.compilerId = "synthetic-compiler-2";
    plan.checks[0].label = "A different explanation";
  }
  for (const execution of inputs.evaluations.evaluationRounds[0].executions) {
    execution.segments[0].resolver.policies = {
      witness: "shortest",
      scheduling: "round-robin",
    };
    execution.observations[0].observerVersion = "synthetic-observer-2";
    execution.observations[0].wcagRefs = ["2.4.3"];
  }
  assert.equal(onlyDetail(report(inputs)).summary.id, expected);
});

test("unsupported kinds retain raw evidence and never borrow focus semantics", () => {
  const input = makeCorrelation();
  for (const plan of input.evaluationRounds[0].plannedExecutions)
    plan.checks[0].checkKind = "urn:other:check";
  for (const execution of input.evaluationRounds[0].executions)
    execution.observations[0].checkKind = "urn:other:check";
  const dataset = report(correlationInputs(input));
  assert.deepEqual(dataset.findings.findings, []);
  assert.equal(
    dataset.manifest.diagnostics.filter(
      (d) => d.code === "unsupported-check-kind",
    ).length,
    12,
  );
  assert.equal(
    dataset.manifest.diagnostics.filter(
      (d) => d.code === "uncorrelated-failure",
    ).length,
    6,
  );
});

test("unknown axe control retains a verified failure without a selector-based finding", () => {
  const source = sourceExcerpts();
  delete source.syntheticSupplements.controlId;
  const dataset = sourceReport(source);
  assert.deepEqual(dataset.findings.findings, []);
  const diagnostic = dataset.manifest.diagnostics.find(
    (d) => d.code === "uncorrelated-failure",
  );
  assert.equal(diagnostic.record.observation.outcome, "failed");
  assert.deepEqual(diagnostic.record.observation.targetSelectors, [
    "#settings",
  ]);
});

test("axe duplicate views deduplicate while different raw scans remain distinct", () => {
  const inputs = convertSourceExcerpts(sourceExcerpts());
  const execution = inputs.evaluations.evaluationRounds[0].executions[0];
  const node = execution.observations[1];
  execution.observations.push({
    ...structuredClone(node),
    id: `${node.id}/view`,
  });
  assert.equal(onlyDetail(report(inputs)).summary.failureObservationCount, 1);
  execution.observations.push({
    ...structuredClone(node),
    id: `${node.id}/other-scan`,
    scanId: "matched-surface",
  });
  assert.equal(onlyDetail(report(inputs)).summary.failureObservationCount, 2);
});

test("axe different rules on one control create separate findings without descriptions", () => {
  const inputs = convertSourceExcerpts(sourceExcerpts());
  const execution = inputs.evaluations.evaluationRounds[0].executions[0];
  const node = execution.observations[1];
  delete node.ruleLabel;
  delete node.expectedBehavior;
  execution.observations.push({
    ...structuredClone(node),
    id: `${node.id}/label`,
    ruleId: "label",
  });
  const dataset = report(inputs);
  assert.equal(dataset.findings.findings.length, 2);
  assert.deepEqual(dataset.findings.findings.map((f) => f.ruleId).sort(), [
    "button-name",
    "label",
  ]);
  assert.ok(
    Object.values(dataset.details).every((d) => d.expectedBehavior === null),
  );
});

test("completed scans without target results and incomplete/inapplicable nodes never become passes", () => {
  for (const category of ["none", "incomplete", "inapplicable"]) {
    const source = sourceExcerpts();
    const scan = source.audit.scans.pageState;
    const [rule] = scan.violations.splice(0);
    if (category !== "none") scan[category].push(rule);
    const dataset = sourceReport(source);
    assert.deepEqual(dataset.findings.findings, []);
    const normalized = normalizeEvaluation(
      convertSourceExcerpts(source).evaluations,
    ).evaluations;
    const nodes =
      normalized.evaluationRounds[0].executions[0].observations.filter(
        (o) => o.type === "axe-node",
      );
    assert.ok(nodes.every((o) => o.outcome !== "passed"));
  }
});

test("v3 input and v2 output contain only the new reporting contracts", () => {
  const inputs = baselineInputs();
  const dataset = report(inputs);
  assert.equal(inputs.evaluations.schemaVersion, 3);
  assert.equal(dataset.manifest.schemaVersion, 2);
  assert.equal(dataset.manifest.revisions.correlation, 2);
  const obsolete = new Set([
    "methods",
    "methodId",
    "methodVersion",
    "requirement",
    "roles",
    "roleOperationIds",
    "roleAttemptIds",
    "intendedModalities",
    "candidateKey",
    "semanticSubject",
    "cycleId",
    "cycleFinishedAt",
    "slotId",
    "cycles",
    "slots",
  ]);
  const inspect = (value) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      assert.ok(!obsolete.has(key), key);
      inspect(child);
    }
  };
  inspect(inputs.evaluations);
  inspect(dataset);
  for (const mutate of [
    (d) => {
      d.manifest.schemaVersion = 1;
    },
    (d) => {
      d.manifest.revisions.correlation = 1;
    },
    (d) => {
      d.details.F1.correlationVersion = 1;
    },
    (d) => {
      d.details.F1.findingSubjectKey = "wrong";
    },
    (d) => {
      d.details.F1.findingSubject.controlId = "urn:other:control";
    },
  ]) {
    const invalid = structuredClone(dataset);
    mutate(invalid);
    assert.throws(
      () => validateDataset(invalid),
      /Invalid manifest|correlation|finding subject/,
    );
  }
  assert.throws(() =>
    generate(
      { ...inputs, evaluations: { ...inputs.evaluations, schemaVersion: 2 } },
      selection,
    ),
  );
});

test("two providers emitting the same kind retain one subject and distinct source checks", () => {
  const inputs = correlationInputs();
  const plan = inputs.evaluations.evaluationRounds[0].plannedExecutions[0];
  const execution = inputs.evaluations.evaluationRounds[0].executions[0];
  const second = structuredClone(plan.checks[0]);
  second.id += "/provider-two";
  second.source.id += "-provider-two";
  second.source.references.checkProvider = "another/restore";
  plan.checks.push(second);
  execution.checkObservers[second.id] = "another-observer-instance";
  execution.observations.push({
    ...structuredClone(execution.observations[0]),
    id: `${execution.observations[0].id}/provider-two`,
    checkId: second.id,
    observerId: "another-observer-instance",
  });
  const dataset = report(inputs);
  assert.equal(dataset.findings.findings.length, 1);
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 7);
});

test("source occurrence links cannot cross proposal boundaries", () => {
  const source = failingSource();
  source.plan.operations[1].source.references.proposalIndex = "2";
  assert.throws(() => sourceReport(source), /crosses proposal boundary/);
});

test("normalized verdict cannot contradict the original source result", () => {
  const inputs = convertSourceExcerpts(sourceExcerpts());
  inputs.evaluations.evaluationRounds[0].executions[0].observations[0].outcome =
    "failed";
  assert.throws(
    () => report(inputs),
    /verdict conflicts with raw check result/,
  );
});

test("a node cannot claim a different audit observer or checkpoint from its capture", () => {
  const inputs = convertSourceExcerpts(sourceExcerpts());
  inputs.evaluations.evaluationRounds[0].executions[0].observations[1].observerId =
    "other-axe";
  assert.throws(() => report(inputs), /Conflicting audit node provenance/);
});

test("completed audit captures alone leave historical target findings unevaluated", () => {
  const inputs = baselineInputs();
  for (const execution of inputs.evaluations.evaluationRounds.at(-1).executions)
    execution.observations = execution.observations.filter(
      (obs) => !(obs.type === "axe-node" && obs.ruleId === "label"),
    );
  const dataset = report(inputs);
  assert.ok(
    dataset.experiences.experiences[0].releases["33.0.12"].availability ===
      "not-evaluated",
  );
  assert.equal(
    dataset.experiences.experiences[0].releases["33.0.12"].findingCount,
    null,
  );
  assert.ok(
    dataset.details.F1.verification.every(
      (row) => Object.values(row.results).flat().length === 0,
    ),
  );
});

test("failed captures preserve diagnostic evidence and never satisfy planned audit scope", () => {
  const inputs = baselineInputs();
  for (const execution of inputs.evaluations.evaluationRounds.at(-1)
    .executions) {
    const removed = execution.observations.filter(
      (obs) => obs.type === "axe-node" && obs.ruleId === "label",
    );
    execution.observations = execution.observations.filter(
      (obs) => !removed.includes(obs),
    );
    for (const capture of execution.auditCaptures.filter((c) =>
      removed.some((obs) => obs.auditId === c.auditId),
    )) {
      capture.status = "failed";
      capture.reason = "Synthetic audit capture failure";
    }
  }
  const dataset = report(inputs);
  assert.equal(dataset.details.F1.summary.failureObservationCount, 0);
  assert.ok(
    dataset.details.F1.verification.every(
      (row) => row.results["missing-result"].length === 2,
    ),
  );
  assert.ok(
    dataset.manifest.diagnostics.some((d) =>
      d.record?.auditCaptures?.some(
        (c) => c.reason === "Synthetic audit capture failure",
      ),
    ),
  );
  assert.equal(
    dataset.experiences.experiences[0].releases["33.0.12"].availability,
    "not-evaluated",
  );
});

test("audit availability joins all declared operation checkpoints to their own captures", () => {
  const inputs = baselineInputs();
  const round = inputs.evaluations.evaluationRounds.at(-1);
  const execution = round.executions[0];
  const plan = round.plannedExecutions.find(
    (plan) => plan.id === execution.plannedExecutionId,
  );
  const scope = plan.auditScopes[0];
  const secondOperation = execution.segments
    .find((segment) => segment.journeyId === "A")
    .paths[0].operations.find((op) => op.subjectId === "urn:nextcloud:mock:b5");
  scope.operationIds.push(secondOperation.planId);
  let dataset = report(inputs);
  assert.equal(
    dataset.experiences.experiences[0].releases["33.0.12"].availability,
    "partial",
  );
  assert.ok(
    dataset.experiences.experiences[0].releases["33.0.12"].reasons.includes(
      "verification-gap",
    ),
  );
  const secondCapture = {
    ...structuredClone(execution.auditCaptures[0]),
    id: `${execution.auditCaptures[0].id}/second`,
    auditId: `${execution.auditCaptures[0].auditId}/second`,
    operationId: secondOperation.id,
  };
  execution.auditCaptures.push(secondCapture);
  dataset = report(inputs);
  assert.equal(
    dataset.experiences.experiences[0].releases["33.0.12"].availability,
    "evaluated",
  );
  assert.equal(dataset.details.F1.summary.failureObservationCount, 6);
});
