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
  Method,
  Observation,
  ReportSelection,
  Slot,
} from "./schema.js";
import type {
  Diagnostic,
  ObservationRecord,
  OperationContext,
  Outcome,
  Trace,
  VerificationRef,
} from "./types.js";

type ObservationSelection = Pick<ReportSelection, "productId" | "asOf">;
export const incompleteDiagnosticCodes: ReadonlySet<string> = new Set([
  "uncorrelated-failure",
  "invalid-result",
  "unattributed-observation",
]);
interface ResolvedObservation {
  record?: ObservationRecord;
  key?: string;
  diagnostics: Diagnostic[];
}
export interface VerificationEntry {
  key: string;
  cycleId: string;
  releaseId: string;
  outcome: Outcome;
  ref: VerificationRef;
}
interface PlannedVerification {
  verifications: VerificationEntry[];
  diagnostics: Diagnostic[];
}

function attributableSubjects(
  observation: Readonly<Observation>,
  method: Readonly<Method>,
  contexts: ReadonlyMap<string, OperationContext>,
): string[] {
  if (method.kind === "focus-restoration")
    return Object.entries(observation.roleOperationIds)
      .filter(([role]) => role === "invoking" || role === "returning")
      .map(([, id]) => contexts.get(id)!)
      .filter((context) => context.operation.inScope)
      .map((context) => context.operation.subjectId);
  const controlIds = observation.roleOperationIds.control
    ? [observation.roleOperationIds.control]
    : observation.targetOperationIds.length
      ? observation.targetOperationIds
      : [observation.atOperationId];
  const operationSubjects = controlIds
    .map((id) => contexts.get(id)!)
    .filter((context) => context.operation.inScope)
    .map((context) => context.operation.subjectId);
  return [
    ...operationSubjects,
    ...(observation.roles.control ? [observation.roles.control] : []),
  ];
}

/** An actual result, its attribution and its correlation are resolved together. */
export function resolveObservation(
  data: PreparedInput,
  cycle: Readonly<Cycle>,
  execution: Readonly<Execution>,
  slot: Readonly<Slot>,
  obs: Readonly<Observation>,
  selection: ObservationSelection,
): ResolvedObservation {
  if (obs.observedAt && Date.parse(obs.observedAt) > Date.parse(selection.asOf))
    return { diagnostics: [] };
  const contexts = unique([
    ...obs.operationIds,
    obs.atOperationId,
    ...obs.targetOperationIds,
    ...Object.values(obs.roleOperationIds),
  ]).map((id) => data.operations.get(id)!);
  const contextsById = new Map(
    contexts.map((context) => [context.operation.id, context]),
  );
  const scoped = contexts.filter((context) => context.operation.inScope);
  if (!scoped.length) return { diagnostics: [] };
  const provenance = {
    cycleId: cycle.id,
    releaseId: execution.releaseId,
    slotId: slot.id,
    observationId: obs.id,
  };
  const possibleSubjects = scoped.map((context) => context.operation.subjectId);
  if (
    !isActualOutcome(obs.outcome) ||
    contextsById.get(obs.atOperationId)!.operation.outcome === "not-executed"
  )
    return {
      diagnostics: [
        {
          code: "invalid-result",
          message:
            "Unrecognized outcome or observation checkpoint was not reached",
          ...provenance,
          experienceIds: data.experienceIds(possibleSubjects),
          record: obs,
        },
      ],
    };
  const method = data.methods.get(obs.methodId)!;
  const experienceIds = data.experienceIds(
    attributableSubjects(obs, method, contextsById),
  );
  const possibleExperienceIds = experienceIds.length
    ? experienceIds
    : data.experienceIds(possibleSubjects);
  const record: ObservationRecord = {
    ...obs,
    outcome: obs.outcome,
    cycleId: cycle.id,
    cycleFinishedAt: cycle.finishedAt!,
    releaseId: execution.releaseId,
    slotId: slot.id,
    executionId: execution.id,
    journeyIds: unique(scoped.map((context) => context.segment.journeyId)),
    segmentIds: unique(contexts.map((context) => context.segment.id)),
    pathIds: unique(contexts.map((context) => context.path.id)),
    environment: execution.environment,
    experienceIds,
    actualModalities: actualModalities(obs, contextsById),
    attempts: contexts
      .flatMap((context) => context.operation.attempts)
      .sort(byId),
    materialisationRefs: unique(
      contexts.flatMap((context) =>
        [
          context.operation.materialisationId,
          ...context.operation.attempts.map(
            (attempt) => attempt.materialisationId,
          ),
        ].filter((id): id is string => !!id),
      ),
    ),
  };
  const attributionDiagnostics: Diagnostic[] = experienceIds.length
    ? []
    : [
        {
          code: "unattributed-observation",
          message: "No explicit experience association",
          ...provenance,
          experienceIds: possibleExperienceIds,
          record,
        },
      ];
  const key = candidateKey(selection.productId, method, record);
  const correlationDiagnostics: Diagnostic[] =
    !key && record.outcome === "failed"
      ? [
          {
            code: "uncorrelated-failure",
            message:
              "Required semantic identity or actual modality is unavailable",
            ...provenance,
            experienceIds: possibleExperienceIds,
            record: {
              observation: record,
              paths: record.pathIds.map((id) => data.paths.get(id)),
            },
          },
        ]
      : [];
  return {
    record,
    key,
    diagnostics: [...attributionDiagnostics, ...correlationDiagnostics],
  };
}

function toActualVerification(
  resolved: ResolvedObservation,
  checks: ReadonlyMap<string, Check>,
): VerificationEntry[] {
  const { record, key } = resolved;
  if (!record || !key) return [];
  return [
    {
      key,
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
    },
  ];
}

export function derivePlannedVerification(
  data: PreparedInput,
  cycle: Readonly<Cycle>,
  execution: Readonly<Execution>,
  slot: Readonly<Slot>,
  check: Readonly<Check>,
  observations: readonly ObservationRecord[],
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
    data.operationsByExecutionPlan.get(execution.id),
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
  const key = candidateKey(productId, data.methods.get(check.methodId)!, {
    ...check,
    actualModalities: {
      ...check.intendedModalities,
      ...actualModalities(actual, data.operations),
    },
  });
  return {
    verifications: key
      ? [{ key, cycleId: cycle.id, releaseId: slot.releaseId, outcome, ref }]
      : [],
    diagnostics: [
      {
        code: outcome,
        message: "Planned check has no usable actual result",
        cycleId: cycle.id,
        releaseId: slot.releaseId,
        slotId: slot.id,
        experienceIds: data.experienceIds(
          plannedOperations
            .filter((operation) => operation.inScope)
            .map((operation) => operation.subjectId),
        ),
        record: {
          ...ref,
          roles: check.roles,
          paths: ref.pathIds.map((id) => data.paths.get(id)),
        },
      },
    ],
  };
}

function missingExecutionVerification(
  data: PreparedInput,
  cycle: Readonly<Cycle>,
  slot: Readonly<Slot>,
  productId: string,
): PlannedVerification {
  const verifications = slot.checks.flatMap((check): VerificationEntry[] => {
    const key = candidateKey(productId, data.methods.get(check.methodId)!, {
      ...check,
      actualModalities: check.intendedModalities ?? {},
    });
    return key
      ? [
          {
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
          },
        ]
      : [];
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
        experienceIds: data.experienceIds(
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

function resolveExecutionEvidence(
  data: PreparedInput,
  cycle: Readonly<Cycle>,
  execution: Readonly<Execution>,
  selection: ObservationSelection,
) {
  const slot = data.slots.get(execution.slotId)!;
  const observations = execution.observations.map((observation) =>
    resolveObservation(data, cycle, execution, slot, observation, selection),
  );
  const records = observations.flatMap((observation) =>
    observation.record ? [observation.record] : [],
  );
  const byCheck = Map.groupBy(records, (record) => record.checkId);
  const planned = slot.checks.map((check) =>
    derivePlannedVerification(
      data,
      cycle,
      execution,
      slot,
      check,
      byCheck.get(check.id) ?? [],
      selection.productId,
    ),
  );
  return {
    observations,
    verifications: [
      ...observations.flatMap((observation) =>
        toActualVerification(observation, data.checks),
      ),
      ...planned.flatMap((verification) => verification.verifications),
    ],
    diagnostics: [
      ...observations.flatMap((observation) => observation.diagnostics),
      ...planned.flatMap((verification) => verification.diagnostics),
    ],
  };
}

export function collectEvidence(
  data: PreparedInput,
  cycles: readonly Cycle[],
  selection: ObservationSelection,
): CollectedEvidence {
  const executions = cycles.flatMap((cycle) =>
    cycle.executions.map((execution) =>
      resolveExecutionEvidence(data, cycle, execution, selection),
    ),
  );
  const missing = cycles.flatMap((cycle) => {
    const executedSlots = new Set(
      cycle.executions.map((execution) => execution.slotId),
    );
    return cycle.slots
      .filter((slot) => !executedSlots.has(slot.id))
      .map((slot) =>
        missingExecutionVerification(data, cycle, slot, selection.productId),
      );
  });
  const observations = executions.flatMap(
    (execution) => execution.observations,
  );
  const records = observations.flatMap((observation) =>
    observation.record ? [observation.record] : [],
  );
  const keys: ReadonlyMap<string, string> = new Map(
    observations.flatMap(({ record, key }) =>
      record && key ? [[record.id, key]] : [],
    ),
  );
  const verificationEntries = [
    ...executions.flatMap((execution) => execution.verifications),
    ...missing.flatMap((verification) => verification.verifications),
  ];
  const verifications = Map.groupBy(
    verificationEntries,
    (verification) => verification.key,
  );
  const pathIds = unique([
    ...records.flatMap((record) => record.pathIds),
    ...verificationEntries.flatMap((verification) => verification.ref.pathIds),
  ]);
  const paths = new Map(pathIds.map((id) => [id, data.paths.get(id)!]));
  const diagnostics = [
    ...executions.flatMap((execution) => execution.diagnostics),
    ...missing.flatMap((verification) => verification.diagnostics),
  ];
  return { diagnostics, records, keys, verifications, paths };
}
export type CollectedEvidence = Readonly<{
  records: readonly ObservationRecord[];
  diagnostics: readonly Diagnostic[];
  keys: ReadonlyMap<string, string>;
  verifications: ReadonlyMap<string, readonly VerificationEntry[]>;
  paths: ReadonlyMap<string, Trace>;
}>;
