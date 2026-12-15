import { unique, byId } from "./canonical.js";
import {
  focusFindingSubject,
  axeFindingSubject,
  findingSubjectKey,
  focusRestoreCheckKind,
} from "./correlation.js";
import {
  actualModalities,
  isActualOutcome,
  observationOperationIds,
} from "./normalize.js";
import type { ExperienceLookup } from "./normalize.js";
import type { FindingSubject } from "./correlation.js";
import type { ExecutionContext } from "./execution-view.js";
import type { Observation, ReportSelection } from "./schema.js";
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
  "unknown-return-operation",
  "unsupported-check-kind",
]);
export interface ResolvedObservation {
  readonly record: ObservationRecord;
  readonly subject?: FindingSubject;
  readonly findingSubjectKey?: string;
}
export interface ObservationProvenance {
  readonly operations: ReadonlyMap<string, OperationContext>;
  readonly paths: ReadonlyMap<string, Trace>;
}
export interface AttributionRules {
  readonly experienceIds: ExperienceLookup;
}

function attributableSubjects(
  obs: Readonly<Observation>,
  operations: ReadonlyMap<string, OperationContext>,
): string[] {
  const ids =
    obs.type === "check-result" && obs.checkKind === focusRestoreCheckKind
      ? [obs.invokingOperationId, obs.returningOperationId]
      : obs.type === "axe-node"
        ? [obs.controlOperationId ?? obs.checkpointOperationId]
        : [];
  return [
    ...ids.flatMap((id) => {
      const op = operations.get(id ?? "")?.operation;
      return op?.inScope ? [op.subjectId] : [];
    }),
    ...(obs.type === "axe-node" && obs.controlId ? [obs.controlId] : []),
  ];
}
function resolveObservation(
  provenance: ObservationProvenance,
  { experienceIds: experienceLookup }: AttributionRules,
  { round, execution, plannedExecution }: ExecutionContext,
  obs: Readonly<Observation>,
  selection: ObservationSelection,
): { observation?: ResolvedObservation; diagnostics: Diagnostic[] } {
  if (obs.observedAt && Date.parse(obs.observedAt) > Date.parse(selection.asOf))
    return { diagnostics: [] };
  const contexts = observationOperationIds(obs).map(
    (id) => provenance.operations.get(id)!,
  );
  const scoped = contexts.filter((context) => context.operation.inScope);
  if (!scoped.length) return { diagnostics: [] };
  const refs = {
    evaluationRoundId: round.id,
    releaseId: execution.releaseId,
    plannedExecutionId: plannedExecution.id,
    observationId: obs.id,
  };
  const possibleSubjects = scoped.map((context) => context.operation.subjectId);
  if (
    !isActualOutcome(obs.outcome) ||
    provenance.operations.get(obs.checkpointOperationId)!.operation.outcome ===
      "not-executed" ||
    (obs.type === "axe-node" &&
      {
        violations: "failed",
        passes: "passed",
        incomplete: "unverifiable",
        inapplicable: "not-applicable",
      }[obs.category] !== obs.outcome)
  )
    return {
      diagnostics: [
        {
          code: "invalid-result",
          message:
            "Unrecognized outcome, inconsistent audit category or checkpoint was not reached",
          ...refs,
          experienceIds: experienceLookup(possibleSubjects),
          record: obs,
        },
      ],
    };
  const experienceIds = experienceLookup(
    attributableSubjects(obs, provenance.operations),
  );
  const possibleExperienceIds = experienceIds.length
    ? experienceIds
    : experienceLookup(possibleSubjects);
  const modalities =
    obs.type === "check-result"
      ? actualModalities(obs, provenance.operations)
      : {};
  const record: ObservationRecord = {
    ...obs,
    outcome: obs.outcome,
    ...refs,
    evaluationRoundFinishedAt: round.finishedAt!,
    inputModeId: plannedExecution.inputModeId,
    executionId: execution.id,
    journeyIds: unique(scoped.map((context) => context.segment.journeyId)),
    segmentIds: unique(contexts.map((context) => context.segment.id)),
    pathIds: unique(contexts.map((context) => context.path.id)),
    environment: execution.environment,
    experienceIds,
    ...modalities,
    attempts: contexts
      .flatMap((context) => context.operation.attempts)
      .sort(byId),
    materialisationRefs: unique(
      contexts.flatMap((context) =>
        [
          context.operation.materialisationId,
          ...context.operation.attempts.map((a) => a.materialisationId),
        ].filter((id): id is string => !!id),
      ),
    ),
  };
  const subject =
    obs.type === "check-result"
      ? focusFindingSubject(selection.productId, { ...obs, ...modalities })
      : axeFindingSubject(selection.productId, obs);
  const diagnostics: Diagnostic[] = [];
  if (
    record.outcome === "unverifiable" &&
    record.type === "check-result" &&
    record.rawResult
  )
    diagnostics.push({
      code: "unverifiable-source-result",
      message: "Source failure lacks independently established defect evidence",
      ...refs,
      experienceIds: possibleExperienceIds,
      record: {
        observation: record,
        paths: record.pathIds.map((id) => provenance.paths.get(id)),
      },
    });
  if (!experienceIds.length)
    diagnostics.push({
      code: "unattributed-observation",
      message: "No explicit experience association",
      ...refs,
      experienceIds: possibleExperienceIds,
      record,
    });
  if (obs.type === "check-result" && obs.checkKind !== focusRestoreCheckKind)
    diagnostics.push({
      code: "unsupported-check-kind",
      message:
        "No source-specific attribution/correlation rule for this check kind",
      ...refs,
      experienceIds: possibleExperienceIds,
      record,
    });
  if (
    obs.type === "check-result" &&
    obs.checkKind === focusRestoreCheckKind &&
    !obs.returningOperationId
  )
    diagnostics.push({
      code: "unknown-return-operation",
      message:
        "Return occurrence is not uniquely supported by checkpoint provenance",
      ...refs,
      experienceIds: possibleExperienceIds,
      record,
    });
  if (!subject && record.outcome === "failed")
    diagnostics.push({
      code: "uncorrelated-failure",
      message: "Required semantic identity or actual modality is unavailable",
      ...refs,
      experienceIds: possibleExperienceIds,
      record: {
        observation: record,
        paths: record.pathIds.map((id) => provenance.paths.get(id)),
      },
    });
  return {
    observation: {
      record,
      subject,
      findingSubjectKey: subject ? findingSubjectKey(subject) : undefined,
    },
    diagnostics,
  };
}
export function resolveObservations(
  executions: readonly ExecutionContext[],
  provenance: ObservationProvenance,
  attribution: AttributionRules,
  selection: ObservationSelection,
) {
  const resolved = executions.flatMap((execution) =>
    execution.execution.observations.map((obs) =>
      resolveObservation(provenance, attribution, execution, obs, selection),
    ),
  );
  return {
    observations: resolved.flatMap(({ observation }) =>
      observation ? [observation] : [],
    ),
    diagnostics: resolved.flatMap(({ diagnostics }) => diagnostics),
  };
}
