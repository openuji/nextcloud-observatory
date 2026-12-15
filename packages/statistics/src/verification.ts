import { unique } from "./canonical.js";
import { candidateKey } from "./correlation.js";
import { actualCheckOperations, actualModalities } from "./normalize.js";
import type { ExperienceLookup } from "./normalize.js";
import type { ObservationProvenance, ResolvedObservation } from "./observations.js";
import type { ExecutionContext, PlannedSlot } from "./selection.js";
import type { Check, Method } from "./schema.js";
import type {
  Diagnostic,
  ObservationRecord,
  OperationContext,
  Outcome,
  VerificationRef,
} from "./types.js";

export interface VerificationEntry {
  // Correlation is optional; the verification and its provenance remain factual.
  readonly key?: string;
  readonly cycleId: string;
  readonly releaseId: string;
  readonly outcome: Outcome;
  readonly ref: VerificationRef;
}
interface PlannedVerification {
  verifications: VerificationEntry[];
  diagnostics: Diagnostic[];
}
interface PlannedVerificationLookups extends ObservationProvenance {
  readonly operationsByExecutionPlan: ReadonlyMap<
    string, ReadonlyMap<string, readonly OperationContext[]>
  >;
}

export function actualVerifications(
  observations: readonly ResolvedObservation[],
  checks: ReadonlyMap<string, Check>,
): VerificationEntry[] {
  return observations.map(({ record, candidate }) => ({
    key: candidate?.key,
    cycleId: record.cycleId,
    releaseId: record.releaseId,
    outcome: record.outcome,
    ref: {
      id: record.id,
      observationId: record.id,
      checkId: record.checkId,
      slotId: record.slotId,
      executionId: record.executionId,
      pathIds: record.pathIds,
      operationIds: record.operationIds,
      applicability:
        checks.get(record.checkId ?? "")?.applicability ?? "applicable",
      ...(record.reason ? { reason: record.reason } : {}),
    },
  }));
}

function derivePlannedVerification(
  { cycle, execution, slot }: ExecutionContext,
  check: Readonly<Check>,
  observations: readonly ObservationRecord[],
  lookups: PlannedVerificationLookups,
  method: Method,
  experienceIds: ExperienceLookup,
  productId: string,
): PlannedVerification {
  if (observations.length) {
    const contradictory =
      observations.some((record) => record.outcome === "failed") &&
      observations.some((record) => record.outcome === "passed");
    return {
      verifications: [],
      diagnostics: contradictory
        ? [
            {
              code: "contradictory-results",
              message: "Both passed and failed results are retained",
              cycleId: cycle.id,
              releaseId: slot.releaseId,
              slotId: slot.id,
              record: {
                checkId: check.id,
                observationIds: observations.map((record) => record.id),
              },
            },
          ]
        : [],
    };
  }
  const operationIds = new Set([
    check.atOperationId,
    ...check.targetOperationIds,
    ...Object.values(check.roleOperationIds),
  ]);
  const plannedOperations = slot.operations.filter((operation) =>
    operationIds.has(operation.id),
  );
  if (!plannedOperations.some((operation) => operation.inScope))
    return { verifications: [], diagnostics: [] };
  const actual = actualCheckOperations(
    check,
    lookups.operationsByExecutionPlan.get(execution.id),
  );
  const reached =
    actual.checkpoint &&
    ["passed", "failed"].includes(actual.checkpoint.operation.outcome);
  const outcome: Outcome =
    check.applicability === "not-applicable"
      ? "not-applicable"
      : reached
        ? "missing-result"
        : "not-executed";
  const related = [actual.checkpoint, ...actual.targets].filter(
    (context) => !!context,
  );
  const ref: VerificationRef = {
    id: `${check.id}/execution/${encodeURIComponent(execution.id)}`,
    checkId: check.id,
    slotId: slot.id,
    executionId: execution.id,
    pathIds: unique(related.map((context) => context.path.id)),
    operationIds: unique(related.map((context) => context.operation.id)),
    applicability: check.applicability,
    plannedCheck: check,
    plannedOperations: slot.operations,
    reason:
      check.applicability === "unknown" ? "unknown-applicability" : outcome,
  };
  const key = candidateKey(productId, method, {
    ...check,
    actualModalities: {
      ...check.intendedModalities,
      ...actualModalities(actual, lookups.operations),
    },
  });
  return {
    verifications: [
      { key, cycleId: cycle.id, releaseId: slot.releaseId, outcome, ref },
    ],
    diagnostics: [
      {
        code: outcome,
        message: "Planned check has no usable actual result",
        cycleId: cycle.id,
        releaseId: slot.releaseId,
        slotId: slot.id,
        experienceIds: experienceIds(
          plannedOperations
            .filter((operation) => operation.inScope)
            .map((operation) => operation.subjectId),
        ),
        record: {
          ...ref,
          roles: check.roles,
          paths: ref.pathIds.map((id) => lookups.paths.get(id)),
        },
      },
    ],
  };
}

function missingExecutionVerification(
  { cycle, slot }: PlannedSlot,
  methods: ReadonlyMap<string, Method>,
  experienceIds: ExperienceLookup,
  productId: string,
): PlannedVerification {
  const verifications = slot.checks.map((check): VerificationEntry => {
    const key = candidateKey(productId, methods.get(check.methodId)!, {
      ...check,
      actualModalities: check.intendedModalities ?? {},
    });
    return {
      key,
      cycleId: cycle.id,
      releaseId: slot.releaseId,
      outcome:
        check.applicability === "not-applicable"
          ? "not-applicable"
          : "not-executed",
      ref: {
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
    };
  });
  return {
    verifications,
    diagnostics: [
      {
        code: "missing-execution",
        message: "Planned slot has no execution record",
        cycleId: cycle.id,
        releaseId: slot.releaseId,
        slotId: slot.id,
        experienceIds: experienceIds(
          slot.operations
            .filter((operation) => operation.inScope)
            .map((operation) => operation.subjectId),
        ),
        record: {
          plannedChecks: slot.checks,
          plannedOperations: slot.operations,
        },
      },
    ],
  };
}

/** Missing obligations remain planned evidence; they never become observations. */
export function plannedVerificationGaps(
  plans: readonly PlannedSlot[],
  executions: readonly ExecutionContext[],
  observations: readonly ResolvedObservation[],
  lookups: PlannedVerificationLookups,
  methods: ReadonlyMap<string, Method>,
  experienceIds: ExperienceLookup,
  productId: string,
) {
  const byExecution = Map.groupBy(observations, ({ record }) => record.executionId);
  const actualPlans = executions.flatMap((context) => {
    const byCheck = Map.groupBy(
      (byExecution.get(context.execution.id) ?? []).map(({ record }) => record),
      (record) => record.checkId,
    );
    return context.slot.checks.map((check) =>
      derivePlannedVerification(
        context, check, byCheck.get(check.id) ?? [], lookups,
        methods.get(check.methodId)!, experienceIds, productId,
      ),
    );
  });
  const executedSlots = new Set(executions.map(({ slot }) => slot.id));
  const missing = plans
    .filter(({ slot }) => !executedSlots.has(slot.id))
    .map((plan) =>
      missingExecutionVerification(plan, methods, experienceIds, productId),
    );
  const planned = [...actualPlans, ...missing];
  return {
    gaps: planned.flatMap(({ verifications }) => verifications),
    diagnostics: planned.flatMap(({ diagnostics }) => diagnostics),
  };
}
