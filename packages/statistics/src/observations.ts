import { unique, byId } from "./canonical.js";
import { candidateKey } from "./correlation.js";
import {
  actualCheckOperations,
  actualModalities,
  isActualOutcome,
} from "./normalize.js";
import type { PreparedInput } from "./normalize.js";
import type {
  Check,
  Cycle,
  Execution,
  Observation,
  ReportSelection,
  Slot,
} from "./schema.js";
import type {
  Diagnostic,
  ObservationRecord,
  Outcome,
  Trace,
  VerificationRef,
} from "./types.js";

export function collectEvidence(
  data: PreparedInput,
  cycles: Cycle[],
  selection: Pick<ReportSelection, "productId" | "asOf">,
) {
  const diagnostics: Diagnostic[] = [];
  const records: ObservationRecord[] = [];
  const keys = new Map<string, string>();
  const verifications = new Map<
    string,
    {
      cycleId: string;
      releaseId: string;
      outcome: Outcome;
      ref: VerificationRef;
    }[]
  >();
  const paths = new Map<string, Trace>();
  const addVerification = (
    key: string,
    cycleId: string,
    releaseId: string,
    outcome: Outcome,
    ref: VerificationRef,
  ) => {
    const list = verifications.get(key) ?? [];
    list.push({ cycleId, releaseId, outcome, ref });
    verifications.set(key, list);
  };
  const rememberPath = (pathId: string) => {
    const found = [...data.operations.values()].find(
      (o) => o.path.id === pathId,
    )!;
    const { path, execution, segment } = found;
    paths.set(pathId, {
      id: path.id,
      executionId: execution.id,
      segmentId: segment.id,
      journeyId: segment.journeyId,
      proposal: path.proposal,
      source: path.source,
      resolver: segment.resolver,
      ...(segment.selection ? { selection: segment.selection } : {}),
      operations: path.operations,
    });
  };

  function recordObservation(
    cycle: Cycle,
    execution: Execution,
    slot: Slot,
    obs: Observation,
  ) {
    if (
      obs.observedAt &&
      Date.parse(obs.observedAt) > Date.parse(selection.asOf)
    )
      return;
    const contexts = unique([
      ...obs.operationIds,
      obs.atOperationId,
      ...obs.targetOperationIds,
      ...Object.values(obs.roleOperationIds),
    ]).map((id) => data.operations.get(id)!);
    const scoped = contexts.filter((c) => c.operation.inScope);
    if (!scoped.length) return;
    if (
      !isActualOutcome(obs.outcome) ||
      data.operations.get(obs.atOperationId)!.operation.outcome ===
        "not-executed"
    ) {
      diagnostics.push({
        code: "invalid-result",
        message:
          "Unrecognized outcome or observation checkpoint was not reached",
        cycleId: cycle.id,
        releaseId: execution.releaseId,
        slotId: slot.id,
        observationId: obs.id,
        experienceIds: data.experienceIds(
          scoped.map((c) => c.operation.subjectId),
        ),
        record: obs,
      });
      return;
    }
    const method = data.methods.get(obs.methodId)!;
    const controlOperationIds = obs.roleOperationIds.control
      ? [obs.roleOperationIds.control]
      : obs.targetOperationIds.length
        ? obs.targetOperationIds
        : [obs.atOperationId];
    const attributableSubjects =
      method.kind === "focus-restoration"
        ? Object.entries(obs.roleOperationIds)
            .filter(([role]) => role === "invoking" || role === "returning")
            .map(([, id]) => data.operations.get(id)!)
            .filter((c) => c.operation.inScope)
            .map((c) => c.operation.subjectId)
        : [
            ...controlOperationIds
              .map((id) => data.operations.get(id)!)
              .filter((c) => c.operation.inScope)
              .map((c) => c.operation.subjectId),
            ...(obs.roles.control ? [obs.roles.control] : []),
          ];
    const experienceIds = data.experienceIds(attributableSubjects);
    const possibleExperienceIds = experienceIds.length
      ? experienceIds
      : data.experienceIds(scoped.map((c) => c.operation.subjectId));
    const record: ObservationRecord = {
      ...obs,
      outcome: obs.outcome,
      cycleId: cycle.id,
      cycleFinishedAt: cycle.finishedAt!,
      releaseId: execution.releaseId,
      slotId: slot.id,
      executionId: execution.id,
      journeyIds: unique(scoped.map((c) => c.segment.journeyId)),
      segmentIds: unique(contexts.map((c) => c.segment.id)),
      pathIds: unique(contexts.map((c) => c.path.id)),
      environment: execution.environment,
      experienceIds,
      actualModalities: actualModalities(obs, data.operations),
      attempts: contexts.flatMap((c) => c.operation.attempts).sort(byId),
      materialisationRefs: unique(
        contexts.flatMap((c) =>
          [
            c.operation.materialisationId,
            ...c.operation.attempts.map((a) => a.materialisationId),
          ].filter((s): s is string => !!s),
        ),
      ),
    };
    records.push(record);
    for (const pathId of record.pathIds) rememberPath(pathId);
    if (!experienceIds.length)
      diagnostics.push({
        code: "unattributed-observation",
        message: "No explicit experience association",
        cycleId: cycle.id,
        releaseId: execution.releaseId,
        slotId: slot.id,
        observationId: obs.id,
        experienceIds: possibleExperienceIds,
        record,
      });
    const key = candidateKey(selection.productId, method, record);
    if (!key) {
      if (obs.outcome === "failed")
        diagnostics.push({
          code: "uncorrelated-failure",
          message:
            "Required semantic identity or actual modality is unavailable",
          cycleId: cycle.id,
          releaseId: execution.releaseId,
          slotId: slot.id,
          observationId: obs.id,
          experienceIds: possibleExperienceIds,
          record: {
            observation: record,
            paths: record.pathIds.map((id) => paths.get(id)),
          },
        });
      return;
    }
    keys.set(record.id, key);
    addVerification(key, cycle.id, execution.releaseId, record.outcome, {
      id: record.id,
      observationId: record.id,
      checkId: record.checkId,
      slotId: slot.id,
      executionId: execution.id,
      pathIds: record.pathIds,
      operationIds: record.operationIds,
      applicability:
        slot.checks.find((c) => c.id === record.checkId)?.applicability ??
        "applicable",
      ...(record.reason ? { reason: record.reason } : {}),
    });
  }

  function recordPlannedVerification(
    cycle: Cycle,
    execution: Execution,
    slot: Slot,
    check: Check,
  ) {
    const actual = actualCheckOperations(check, execution.id, data.operations);
    const observations = records.filter(
      (o) => o.executionId === execution.id && o.checkId === check.id,
    );
    if (observations.length) {
      if (
        observations.some((o) => o.outcome === "failed") &&
        observations.some((o) => o.outcome === "passed")
      )
        diagnostics.push({
          code: "contradictory-results",
          message: "Both passed and failed results are retained",
          cycleId: cycle.id,
          releaseId: slot.releaseId,
          slotId: slot.id,
          record: {
            checkId: check.id,
            observationIds: observations.map((o) => o.id),
          },
        });
      return;
    }
    const plannedOps = slot.operations.filter((op) =>
      [
        check.atOperationId,
        ...check.targetOperationIds,
        ...Object.values(check.roleOperationIds),
      ].includes(op.id),
    );
    if (!plannedOps.some((o) => o.inScope)) return;
    const reached =
      actual.checkpoint &&
      ["passed", "failed"].includes(actual.checkpoint.operation.outcome);
    const outcome: Outcome =
      check.applicability === "not-applicable"
        ? "not-applicable"
        : reached
          ? "missing-result"
          : "not-executed";
    const related = [actual.checkpoint, ...actual.targets].filter((o) => !!o);
    const ref: VerificationRef = {
      id: `${check.id}/execution/${encodeURIComponent(execution.id)}`,
      checkId: check.id,
      slotId: slot.id,
      executionId: execution.id,
      pathIds: unique(related.map((o) => o.path.id)),
      operationIds: unique(related.map((o) => o.operation.id)),
      applicability: check.applicability,
      plannedCheck: check,
      plannedOperations: slot.operations,
      reason:
        check.applicability === "unknown" ? "unknown-applicability" : outcome,
    };
    for (const pathId of ref.pathIds) rememberPath(pathId);
    const key = candidateKey(
      selection.productId,
      data.methods.get(check.methodId)!,
      {
        ...check,
        actualModalities: {
          ...check.intendedModalities,
          ...actualModalities(actual, data.operations),
        },
      },
    );
    if (key) addVerification(key, cycle.id, slot.releaseId, outcome, ref);
    diagnostics.push({
      code: outcome,
      message: "Planned check has no usable actual result",
      cycleId: cycle.id,
      releaseId: slot.releaseId,
      slotId: slot.id,
      experienceIds: data.experienceIds(
        plannedOps.filter((o) => o.inScope).map((o) => o.subjectId),
      ),
      record: {
        ...ref,
        roles: check.roles,
        paths: ref.pathIds.map((id) => paths.get(id)),
      },
    });
  }

  function recordMissingExecution(cycle: Cycle, slot: Slot) {
    for (const check of slot.checks) {
      const key = candidateKey(
        selection.productId,
        data.methods.get(check.methodId)!,
        { ...check, actualModalities: check.intendedModalities ?? {} },
      );
      if (key)
        addVerification(
          key,
          cycle.id,
          slot.releaseId,
          check.applicability === "not-applicable"
            ? "not-applicable"
            : "not-executed",
          {
            id: `${check.id}/missing-execution`,
            checkId: check.id,
            slotId: slot.id,
            executionId: null,
            operationIds: [],
            pathIds: [],
            applicability: check.applicability,
            reason: "missing-execution",
            plannedCheck: check,
            plannedOperations: slot.operations,
          },
        );
    }
    diagnostics.push({
      code: "missing-execution",
      message: "Planned slot has no execution record",
      cycleId: cycle.id,
      releaseId: slot.releaseId,
      slotId: slot.id,
      experienceIds: data.experienceIds(
        slot.operations.filter((o) => o.inScope).map((o) => o.subjectId),
      ),
      record: {
        plannedChecks: slot.checks,
        plannedOperations: slot.operations,
      },
    });
  }

  for (const cycle of cycles) {
    for (const execution of cycle.executions) {
      const slot = cycle.slots.find((s) => s.id === execution.slotId)!;
      for (const obs of execution.observations)
        recordObservation(cycle, execution, slot, obs);
      for (const check of slot.checks)
        recordPlannedVerification(cycle, execution, slot, check);
    }
    for (const slot of cycle.slots) {
      if (!cycle.executions.some((e) => e.slotId === slot.id))
        recordMissingExecution(cycle, slot);
    }
  }

  return { diagnostics, records, keys, verifications, paths };
}
export type CollectedEvidence = ReturnType<typeof collectEvidence>;
