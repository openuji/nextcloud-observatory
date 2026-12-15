// Contract excerpts from journey-mesh 27060aa293966e4091384487537443d8da6e0282.
// This is test-only conversion, not a TestRecord reader or an upstream integration.
import { emptyInput, round } from "./builders.mjs";
export const focusKind = "urn:openuji:check:focus-restore";
const open = "urn:model:open-settings";
const close = "urn:model:close-settings";
const state = "urn:model:settings-closed";
const control = "urn:model:settings-button";
export function sourceExcerpts() {
  const check = {
    id: "check-17",
    kind: focusKind,
    at: "op-state-after-return",
    target: "op-invocation",
    label: "Restore focus to opener",
    source: {
      references: {
        checkProvider: "focus/restore",
        afterEdge: close,
        targetEdge: open,
        compilerId: "ujg:ed@synthetic",
        proposalIndex: "0",
        sessionInstance: "1",
      },
    },
  };
  const operations = [
    {
      id: "op-invocation",
      kind: "transition",
      transition: { id: open },
      source: { references: { proposalIndex: "0", sessionInstance: "1" } },
    },
    {
      id: "op-return",
      kind: "transition",
      transition: { id: close },
      source: { references: { proposalIndex: "0", sessionInstance: "1" } },
    },
    {
      id: "op-state-after-return",
      kind: "state",
      state: { id: state },
      source: { references: { proposalIndex: "0", sessionInstance: "1" } },
    },
  ];
  const result = {
    checkId: "check-17",
    executionId: "execution-1",
    status: "passed",
  };
  return {
    plan: { id: "plan-1", checks: [check], operations },
    checkObservers: { "check-17": "focus-1" },
    focus: {
      id: "focus-1",
      kind: "focus-restore",
      measurements: [],
      checks: [result],
      evidence: { checks: [result] },
      errors: [],
    },
    inputActions: [
      {
        id: "action-1",
        runId: "run-1",
        executionId: "execution-1",
        inputModeId: "preferred-input",
        operationId: "op-invocation",
        modalityId: "observability:keyboard",
        command: "press",
        materializationId: "urn:model:open-keyboard",
        stepId: "urn:model:open-step",
        gesture: "Enter",
        unit: "adapter-command",
        status: "completed",
      },
      {
        id: "action-2",
        runId: "run-1",
        executionId: "execution-1",
        inputModeId: "preferred-input",
        operationId: "op-return",
        modalityId: "observability:pointer",
        command: "click",
        gesture: "left",
        unit: "adapter-command",
        status: "completed",
      },
    ],
    axe: {
      id: "axe-1",
      kind: "axe",
      measurements: [],
      errors: [],
      evidence: {
        reportId: "axe-report",
        createdAt: "2026-12-14T08:30:00Z",
        wcagTags: ["wcag2a"],
        journal: [
          {
            kind: "operation-observed",
            evidence: {
              runId: "run-1",
              executionId: "execution-1",
              inputModeId: "preferred-input",
              stage: "state-asserted",
              operation: operations[2],
              expectedMatchCount: 1,
              screenshot: { kind: "not-requested" },
              audit: {
                kind: "completed",
                document: { href: "audit-1.axe.json" },
              },
            },
          },
        ],
      },
    },
    // AxeResults excerpts; unrelated axe fields are omitted intentionally.
    audit: {
      auditId: "audit-1",
      scans: {
        pageState: {
          testEngine: { name: "axe-core", version: "synthetic-4" },
          violations: [
            {
              id: "button-name",
              help: "Buttons must have discernible text",
              description: "Ensure buttons have discernible text",
              tags: ["wcag2a", "wcag412"],
              nodes: [{ target: ["#settings"] }],
            },
          ],
          passes: [],
          incomplete: [],
          inapplicable: [],
        },
      },
    },
    syntheticSupplements: {
      // Neither return-operation anchoring nor canonical node mapping is an upstream field.
      returningOperationId: "op-return",
      controlId: control,
      // Grouping commands into an input attempt requires explicit provenance.
      attemptActions: {
        "attempt-open": ["action-1"],
        "attempt-return": ["action-2"],
      },
    },
  };
}
export const sourceExperiences = {
  revision: "source-fixture-1",
  experiences: [
    { id: "settings", label: "Settings", subjects: [open, close, control] },
  ],
};

/** Only joins shown source excerpts and explicitly synthetic orchestration/mapping facts. */
export function convertSourceExcerpts(source) {
  const input = emptyInput([]);
  input.subjects = [open, close, state, control].map((id) => ({
    id,
    kind: id === state ? "state" : id === control ? "control" : "transition",
    label: id,
    documentId: "urn:model:settings",
    revision: "synthetic-model-1",
    sourceIds: [id],
  }));
  const evaluationRound = round("source-round", "2026-12-14");
  input.evaluationRounds.push(evaluationRound);
  const qualify = (id) => `source:run-1/test-1/${id}`;
  const executionId = qualify("execution-1");
  const planId = (id) => qualify(`planned/${id}`);
  const operations = source.plan.operations.map((operation) => {
    const actions = source.inputActions.filter(
      (action) =>
        action.executionId === "execution-1" &&
        action.operationId === operation.id,
    );
    const attempts = Object.entries(
      source.syntheticSupplements.attemptActions,
    ).flatMap(([id, actionIds]) => {
      const associated = actions.filter((action) =>
        actionIds.includes(action.id),
      );
      if (!associated.length) return [];
      const modalities = [
        ...new Set(associated.map((action) => action.modalityId)),
      ];
      return [
        {
          id: qualify(id),
          ...(modalities.length === 1 ? { modalityId: modalities[0] } : {}),
          outcome: associated.some((action) => action.status === "failed")
            ? "failed"
            : "passed",
          gestures: associated.flatMap((action) =>
            action.gesture ? [action.gesture] : [],
          ),
          ...(associated[0].materializationId
            ? { materialisationId: associated[0].materializationId }
            : {}),
        },
      ];
    });
    return {
      id: qualify(operation.id),
      planId: planId(operation.id),
      subjectId: operation.transition?.id ?? operation.state.id,
      kind: operation.kind,
      inScope: true,
      outcome: "passed",
      attempts,
      evidence: [],
      source: { id: operation.id, references: operation.source.references },
    };
  });
  const check = source.plan.checks[0];
  const plannedCheck = {
    id: qualify(check.id),
    checkKind: check.kind,
    label: check.label,
    checkpointOperationId: planId(check.at),
    targetOperationId: check.target ? planId(check.target) : undefined,
    applicability: "applicable",
    source: {
      id: check.id,
      at: check.at,
      target: check.target,
      references: check.source.references,
    },
    ...(source.syntheticSupplements.returningOperationId
      ? {
          returningOperationId: planId(
            source.syntheticSupplements.returningOperationId,
          ),
        }
      : {}),
  };
  const plannedExecution = {
    id: qualify("planned-execution"),
    testId: "test-1",
    releaseId: "33.0.12",
    inputModeId: "preferred-input",
    expectationsKnown: true,
    operations: operations.map((op) => ({
      id: op.planId,
      subjectId: op.subjectId,
      kind: op.kind,
      inScope: true,
      journeyId: "settings-journey",
    })),
    checks: [plannedCheck],
    auditScopes: [
      {
        id: qualify("audit-scope"),
        observerKind: "axe",
        operationIds: [planId(check.at)],
        controlIds: [],
        applicability: "applicable",
      },
    ],
  };
  const observations = source.focus.checks.map((result, index) => {
    // Current upstream `failed` conflates defects and unavailable focus capability.
    const outcome =
      result.status === "passed"
        ? "passed"
        : (source.syntheticSupplements.focusOutcome ?? "unverifiable");
    return {
      id: qualify(`result-${index}`),
      type: "check-result",
      observerId: source.focus.id,
      observerKind: source.focus.kind,
      checkId: qualify(result.checkId),
      checkKind: check.kind,
      checkpointOperationId: qualify(check.at),
      operationIds: [qualify(check.at)],
      outcome,
      ...(outcome === "unverifiable"
        ? { reason: "source-focus-failure-unclassified" }
        : {}),
      rawResult: { ...result },
      source: { runId: "run-1", testId: "test-1", executionId: "execution-1" },
      synthetic: true,
      evidence: [
        {
          availability: "available",
          href: "evidence/source-excerpts.json",
          contentType: "application/json",
          anchor: `${result.checkId}/${result.executionId}`,
        },
      ],
    };
  });
  const fact = source.axe.evidence.journal[0].evidence;
  const auditId = qualify(source.audit.auditId);
  const scan = source.audit.scans.pageState;
  for (const category of ["violations", "passes", "incomplete", "inapplicable"])
    for (const rule of scan[category])
      for (const [nodeIndex, node] of rule.nodes.entries())
        observations.push({
          id: qualify(
            `${source.audit.auditId}/page-state/${category}/${rule.id}/${nodeIndex}`,
          ),
          type: "axe-node",
          observerId: source.axe.id,
          observerKind: source.axe.kind,
          auditId,
          scanId: "page-state",
          category,
          ruleId: rule.id,
          nodeIndex,
          ...(source.syntheticSupplements.controlId
            ? { controlId: source.syntheticSupplements.controlId }
            : {}),
          checkpointOperationId: qualify(fact.operation.id),
          operationIds: [qualify(fact.operation.id)],
          targetSelectors: node.target,
          ruleLabel: rule.help,
          expectedBehavior: rule.description,
          wcagRefs: rule.tags,
          engineVersion: scan.testEngine.version,
          outcome: {
            violations: "failed",
            passes: "passed",
            incomplete: "unverifiable",
            inapplicable: "not-applicable",
          }[category],
          synthetic: true,
          evidence: [
            {
              availability: "available",
              href: `evidence/${fact.audit.document.href}`,
              contentType: "application/json",
              anchor: `${source.audit.auditId}/page-state/${rule.id}/${nodeIndex}`,
            },
          ],
        });
  const execution = {
    id: executionId,
    plannedExecutionId: plannedExecution.id,
    testId: "test-1",
    releaseId: "33.0.12",
    checkObservers: Object.fromEntries(
      Object.entries(source.checkObservers).map(([id, observerId]) => [
        qualify(id),
        observerId,
      ]),
    ),
    environment: {
      fixtureRevision: "synthetic-source-1",
      configRevision: "synthetic-job-1",
      modelRevision: "synthetic-model-1",
      toolRevision: "journey-mesh-source-27060aa",
      conditions: {},
    },
    outcome: "completed",
    segments: [
      {
        id: qualify("segment"),
        journeyId: "settings-journey",
        touchpoint: "web",
        resolver: { id: "scenario", policies: { witness: "shortest" } },
        paths: [
          {
            id: qualify("path-0"),
            proposal: "settings",
            source: "urn:model:settings",
            operations,
          },
        ],
      },
    ],
    auditCaptures: [
      {
        id: qualify("capture"),
        scopeId: qualify("audit-scope"),
        observerId: source.axe.id,
        observerKind: "axe",
        operationId: qualify(fact.operation.id),
        auditId,
        status: fact.audit.kind === "completed" ? "completed" : "failed",
        evidence: [],
      },
    ],
    observations,
  };
  evaluationRound.plannedExecutions.push(plannedExecution);
  evaluationRound.executions.push(execution);
  input.evidenceAssets.push({
    href: "evidence/source-excerpts.json",
    contentType: "application/json",
    content: JSON.stringify({ synthetic: true, source }),
  });
  input.evidenceAssets.push({
    href: `evidence/${fact.audit.document.href}`,
    contentType: "application/json",
    content: JSON.stringify({ synthetic: true, ...source.audit }),
  });
  return {
    evaluations: input,
    experiences: sourceExperiences,
    issues: { revision: "no-issues", associations: [] },
    snapshots: [],
  };
}
