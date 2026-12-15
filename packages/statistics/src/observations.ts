import { unique, byId } from "./canonical.js";
import { semanticCandidate } from "./correlation.js";
import {
  actualModalities,
  isActualOutcome,
} from "./normalize.js";
import type { ExperienceLookup } from "./normalize.js";
import type { SemanticCandidate } from "./correlation.js";
import type { ExecutionContext } from "./execution-view.js";
import type {
  Method,
  Observation,
  ReportSelection,
} from "./schema.js";
import type {
  Diagnostic,
  ObservationRecord,
  OperationContext,
  Trace,
} from "./types.js";

type ObservationSelection = Pick<ReportSelection, "productId" | "asOf">;
export const incompleteDiagnosticCodes: ReadonlySet<string> = new Set([
  "uncorrelated-failure",
  "invalid-result",
  "unattributed-observation",
]);
export interface ResolvedObservation {
  readonly record: ObservationRecord;
  readonly candidate?: SemanticCandidate;
}
export interface ObservationProvenance {
  readonly operations: ReadonlyMap<string, OperationContext>;
  readonly paths: ReadonlyMap<string, Trace>;
}
export interface AttributionRules {
  readonly methods: ReadonlyMap<string, Method>;
  readonly experienceIds: ExperienceLookup;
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
function resolveObservation(
  provenanceLookup: ObservationProvenance,
  { methods, experienceIds: experienceLookup }: AttributionRules,
  { cycle, execution, slot }: ExecutionContext,
  obs: Readonly<Observation>,
  selection: ObservationSelection,
): { observation?: ResolvedObservation; diagnostics: Diagnostic[] } {
  if (obs.observedAt && Date.parse(obs.observedAt) > Date.parse(selection.asOf))
    return { diagnostics: [] };
  const contexts = unique([
    ...obs.operationIds,
    obs.atOperationId,
    ...obs.targetOperationIds,
    ...Object.values(obs.roleOperationIds),
  ]).map((id) => provenanceLookup.operations.get(id)!);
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
          experienceIds: experienceLookup(possibleSubjects),
          record: obs,
        },
      ],
    };
  const method = methods.get(obs.methodId)!;
  const experienceIds = experienceLookup(
    attributableSubjects(obs, method, contextsById),
  );
  const possibleExperienceIds = experienceIds.length
    ? experienceIds
    : experienceLookup(possibleSubjects);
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
  const candidate = semanticCandidate(selection.productId, method, record);
  const correlationDiagnostics: Diagnostic[] =
    !candidate && record.outcome === "failed"
      ? [
          {
            code: "uncorrelated-failure",
            message:
              "Required semantic identity or actual modality is unavailable",
            ...provenance,
            experienceIds: possibleExperienceIds,
            record: {
              observation: record,
              paths: record.pathIds.map((id) => provenanceLookup.paths.get(id)),
            },
          },
        ]
      : [];
  return {
    observation: { record, candidate },
    diagnostics: [...attributionDiagnostics, ...correlationDiagnostics],
  };
}

export function resolveObservations(
  executions: readonly ExecutionContext[],
  provenance: ObservationProvenance,
  attribution: AttributionRules,
  selection: ObservationSelection,
) {
  const resolved = executions.flatMap((execution) =>
    execution.execution.observations.map((observation) =>
      resolveObservation(
        provenance, attribution, execution, observation, selection,
      ),
    ),
  );
  return {
    observations: resolved.flatMap(({ observation }) =>
      observation ? [observation] : [],
    ),
    diagnostics: resolved.flatMap(({ diagnostics }) => diagnostics),
  };
}
