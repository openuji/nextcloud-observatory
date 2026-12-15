// Synthetic execution facts only. No reporting calculations or experience taxonomy.
export const releases = ["33.0.12", "34.0.7", "35.0.4"];
export const subjectId = (value) => `urn:nextcloud:mock:${value}`;
// Exact extension-owned kind at journey-mesh 27060aa, focus/src/kind.ts.
export const focusRestoreCheckKind = "urn:openuji:check:focus-restore";
export function emptyInput(subjects) {
  return {
    schemaVersion: 3,
    synthetic: true,
    productId: "nextcloud",
    sourceRevision: "synthetic-evaluations-3",
    releases: releases.map((id) => ({ id, track: id.split(".")[0] })),
    subjects: subjects.map((s) => ({
      id: subjectId(s.id),
      kind: s.kind ?? "transition",
      label: s.label ?? s.id,
      documentId: "urn:nextcloud:mock:model",
      revision: "mock-1",
      sourceIds: [s.id],
    })),
    subjectAliases: [],
    findingAliases: [],
    evaluationRounds: [],
    evidenceAssets: [],
  };
}
export function round(id, date) {
  return {
    id,
    productId: "nextcloud",
    population: "release",
    scope: {
      platform: "desktop",
      touchpoint: "web",
      browser: "chromium",
      device: "desktop",
    },
    startedAt: `${date}T08:00:00Z`,
    finishedAt: `${date}T09:00:00Z`,
    plannedExecutions: [],
    executions: [],
  };
}
function evidenceFor(input, observationId, outcome, available) {
  const refs = [
    {
      availability: "unavailable",
      reason: "Synthetic fixture has no screenshot or video.",
    },
  ];
  if (available) {
    const href = `evidence/${encodeURIComponent(observationId)}.json`;
    refs.push({
      availability: "available",
      href,
      contentType: "application/json",
      anchor: observationId,
    });
    input.evidenceAssets.push({
      href,
      contentType: "application/json",
      content:
        JSON.stringify({ synthetic: true, observationId, outcome }) + "\n",
    });
  }
  return refs;
}
export function addExecution(input, evaluationRound, spec) {
  const {
    release,
    journey,
    mode,
    actualModality,
    paths,
    checks = [],
    audits = [],
    evidence = false,
  } = spec;
  const suffix = spec.name ?? `${release}/${journey}/${mode}`;
  const plannedExecutionId = `mock:slot/${evaluationRound.id}/${suffix}`;
  const executionId =
    spec.executionId ?? `mock:execution/${evaluationRound.id}/${suffix}`;
  const plannedExecution = {
    id: plannedExecutionId,
    releaseId: release,
    testId: journey,
    inputModeId: mode,
    expectationsKnown: true,
    operations: [],
    checks: [],
    auditScopes: [],
  };
  const execution = {
    id: executionId,
    plannedExecutionId,
    testId: journey,
    releaseId: release,
    environment: {
      fixtureRevision: "mock-1",
      configRevision: "mock-1",
      toolRevision: "mock-1",
      modelRevision: `mock-model-${evaluationRound.id}`,
      conditions: {},
    },
    outcome: "completed",
    checkObservers: {},
    segments: [],
    auditCaptures: [],
    observations: [],
  };
  for (const p of paths) {
    const journeyId = p.journey ?? journey;
    let segment = execution.segments.find((s) => s.journeyId === journeyId);
    if (!segment) {
      segment = {
        id: `${executionId}/segment/${journeyId}`,
        journeyId,
        touchpoint: "web",
        resolver: {
          id: spec.resolver ?? (journey === "A" ? "scenario" : "dialog-paths"),
          revision: "mock-1",
        },
        selection: {
          kind: spec.resolver === "custom" ? "journey" : "scenario",
          id: journeyId,
        },
        paths: [],
      };
      execution.segments.push(segment);
    }
    const path = {
      id: `${segment.id}/path/${p.id}`,
      proposal: p.id,
      source: "urn:nextcloud:mock:model@mock-1",
      operations: [],
    };
    for (const [index, rawSubject] of p.subjects.entries()) {
      const subject =
        typeof rawSubject === "string" ? { id: rawSubject } : rawSubject;
      const id = `${path.id}/operation/${index + 1}`;
      const planId = `${plannedExecutionId}/path/${p.id}/operation/${index + 1}`;
      const inScope = subject.inScope ?? subject.id !== "s1";
      const outcome = subject.outcome ?? "passed";
      const modalityId = subject.modalityId ?? actualModality;
      const materialisationId =
        subject.materialisationId ??
        `${mode}/${subject.id}/${release === "35.0.4" && subject.id === "a1" ? "variant-2" : "variant-1"}`;
      plannedExecution.operations.push({
        id: planId,
        subjectId: subjectId(subject.id),
        journeyId,
        inScope,
        kind: "transition",
      });
      path.operations.push({
        id,
        planId,
        subjectId: subjectId(subject.id),
        kind: "transition",
        inScope,
        outcome,
        ...(outcome === "not-executed"
          ? {}
          : { modalityId, materialisationId }),
        occurrence: { fileInstance: p.fileInstance ?? "synthetic-file" },
        evidence: [],
        attempts:
          outcome === "not-executed"
            ? []
            : [
                {
                  id: `${id}/attempt/primary`,
                  modalityId,
                  materialisationId,
                  outcome,
                },
              ],
      });
    }
    segment.paths.push(path);
  }
  for (const [index, specCheck] of checks.entries()) {
    const path = execution.segments
      .flatMap((s) => s.paths)
      .find((p) => p.proposal === specCheck.path);
    const returning = path.operations.filter(
      (o) => o.subjectId === subjectId(specCheck.returning),
    )[specCheck.returningOccurrence ?? 0];
    const invoking = path.operations.filter(
      (o) => o.subjectId === subjectId(specCheck.invoking),
    )[specCheck.invokingOccurrence ?? 0];
    const stateSubjectId = subjectId(`checkpoint-${specCheck.returning}`);
    if (!input.subjects.some((s) => s.id === stateSubjectId))
      input.subjects.push({
        id: stateSubjectId,
        kind: "state",
        label: "Synthetic post-return checkpoint",
        documentId: "urn:nextcloud:mock:model",
        revision: "mock-1",
        sourceIds: [stateSubjectId],
      });
    let checkpoint = path.operations.find(
      (o) => o.id === `${returning.id}/checkpoint`,
    );
    if (!checkpoint) {
      checkpoint = {
        id: `${returning.id}/checkpoint`,
        planId: `${returning.planId}/checkpoint`,
        subjectId: stateSubjectId,
        kind: "state",
        inScope: returning.inScope,
        outcome: returning.outcome,
        attempts: [],
        evidence: [],
      };
      path.operations.splice(
        path.operations.indexOf(returning) + 1,
        0,
        checkpoint,
      );
      plannedExecution.operations.push({
        id: checkpoint.planId,
        subjectId: stateSubjectId,
        journeyId: execution.segments.find((s) => s.paths.includes(path))
          .journeyId,
        inScope: checkpoint.inScope,
        kind: "state",
      });
    }
    const check = {
      id: `${plannedExecutionId}/check/${index + 1}`,
      checkKind: specCheck.checkKind ?? focusRestoreCheckKind,
      label: "Focus restoration",
      checkpointOperationId: checkpoint.planId,
      targetOperationId: invoking.planId,
      invokingTransitionId: invoking.subjectId,
      returningTransitionId: returning.subjectId,
      returningOperationId: returning.planId,
      intendedInvokingModalityId: actualModality,
      intendedReturningModalityId: actualModality,
      applicability: specCheck.applicability ?? "applicable",
      source: {
        id: `check-${index + 1}`,
        at: checkpoint.planId,
        target: invoking.planId,
        references: {
          checkProvider: specCheck.checkProvider ?? "focus/restore",
          afterEdge: returning.subjectId,
          targetEdge: invoking.subjectId,
          compilerId: "synthetic-compiler",
          modelRevision: "mock-1",
        },
      },
    };
    plannedExecution.checks.push(check);
    execution.checkObservers[check.id] = "focus-observer";
    if (specCheck.outcome === null) continue;
    const observationId = `${executionId}/observation/check-${index + 1}`;
    execution.observations.push({
      id: observationId,
      type: "check-result",
      checkId: check.id,
      checkKind: check.checkKind,
      observerId: "focus-observer",
      observerKind: "focus-restore",
      invokingTransitionId: invoking.subjectId,
      returningTransitionId: returning.subjectId,
      invokingOperationId: invoking.id,
      returningOperationId: returning.id,
      operationIds: [invoking.id, returning.id, checkpoint.id],
      checkpointOperationId: checkpoint.id,
      targetOperationId: invoking.id,
      outcome: specCheck.outcome,
      ...(specCheck.reason ? { reason: specCheck.reason } : {}),
      synthetic: true,
      evidence: evidenceFor(input, observationId, specCheck.outcome, evidence),
    });
  }
  for (const [index, audit] of audits.entries()) {
    const path = execution.segments
      .flatMap((s) => s.paths)
      .find((p) => p.proposal === audit.path);
    const operation = path.operations.find(
      (o) => o.subjectId === subjectId(audit.at),
    );
    const scope = {
      id: `${plannedExecutionId}/audit-scope/${index + 1}`,
      observerKind: "axe",
      operationIds: [operation.planId],
      controlIds: audit.control ? [subjectId(audit.control)] : [],
      syntheticTargetRuleId: audit.ruleId,
      synthetic: true,
      applicability: audit.applicability ?? "applicable",
    };
    plannedExecution.auditScopes.push(scope);
    if (audit.outcome === null) continue;
    const auditId = `${executionId}/audit/${index + 1}`;
    execution.auditCaptures.push({
      id: `${auditId}/capture`,
      scopeId: scope.id,
      observerId: "axe-observer",
      observerKind: "axe",
      operationId: operation.id,
      status:
        audit.applicability === "not-applicable"
          ? "not-applicable"
          : "completed",
      auditId,
      synthetic: true,
      evidence: [],
    });
    const observationId = `${executionId}/observation/axe-${index + 1}`;
    const ruleLabel =
      audit.ruleId === "label"
        ? "Synthetic accessible label check"
        : "Synthetic button name check";
    execution.observations.push({
      id: observationId,
      type: "axe-node",
      observerId: "axe-observer",
      observerKind: "axe",
      auditId,
      scanId: "page-state",
      category:
        {
          failed: "violations",
          passed: "passes",
          unverifiable: "incomplete",
          "not-applicable": "inapplicable",
        }[audit.outcome] ?? "violations",
      ruleId: audit.ruleId,
      nodeIndex: 0,
      ...(audit.control ? { controlId: subjectId(audit.control) } : {}),
      controlOperationId: operation.id,
      operationIds: [operation.id],
      checkpointOperationId: operation.id,
      outcome: audit.outcome,
      ruleLabel,
      expectedBehavior:
        audit.ruleId === "label"
          ? "The evaluated selection control has an accessible name."
          : "The evaluated action control has an accessible name.",
      synthetic: true,
      engineVersion: "synthetic-axe-1",
      evidence: evidenceFor(input, observationId, audit.outcome, evidence),
    });
  }
  evaluationRound.plannedExecutions.push(plannedExecution);
  evaluationRound.executions.push(execution);
  return { plannedExecution, execution };
}
