import { focusRestoreCheckKind } from "./correlation.js";
import { unique } from "./canonical.js";
import { usableOutcomes, isAuditScopeComplete } from "./normalize.js";
import { incompleteDiagnosticCodes } from "./observations.js";
import type { AttributionRules, ResolvedObservation } from "./observations.js";
import type { CurrentRoundFacts } from "./execution-view.js";
import type {
  Check,
  ExperienceCatalogue,
  PlannedExecution,
  PlannedAuditScope,
} from "./schema.js";
import type { Cell, Diagnostic } from "./types.js";

interface PlannedScope {
  readonly plannedExecution: Readonly<
    Pick<PlannedExecution, "id" | "expectationsKnown">
  >;
  readonly operations: Readonly<PlannedExecution["operations"]>;
  readonly checks: readonly Check[];
  readonly auditScopes: readonly PlannedAuditScope[];
}
type ExperienceCells<Value> = ReadonlyMap<string, ReadonlyMap<string, Value>>;
type CellAvailability = Pick<Cell, "availability" | "reasons">;

export interface ExperienceReportScope {
  readonly catalogue: readonly Pick<
    ExperienceCatalogue["experiences"][number],
    "id" | "label"
  >[];
  readonly releaseIds: readonly string[];
}
export interface CurrentAvailabilityEvidence {
  readonly current: CurrentRoundFacts;
  readonly observations: readonly ResolvedObservation[];
  readonly diagnostics: readonly Diagnostic[];
}
export interface ExperienceEvaluationEvidence {
  readonly planned: readonly PlannedScope[];
  readonly reached: {
    readonly plannedExecutionIds: ReadonlySet<string>;
    readonly operationIds: ReadonlySet<string>;
  };
  readonly verified: {
    readonly checkIds: ReadonlySet<string>;
    readonly completedAuditScopeIds: ReadonlySet<string>;
    readonly hasUsableResult: boolean;
  };
  readonly diagnosticCodes: readonly string[];
}
interface ExperienceRelations {
  readonly findings: ExperienceCells<readonly string[]>;
  readonly availability: ExperienceCells<CellAvailability>;
  readonly journeys: ReadonlyMap<string, readonly string[]>;
}

/** Index the two cell axes separately, storing domain values directly. */
function groupByExperienceAndRelease<
  Membership extends { experienceId: string; releaseId: string },
  Value,
>(
  memberships: readonly Membership[],
  value: (membership: Membership) => Value,
) {
  const cells = new Map<string, Map<string, Value[]>>();
  for (const membership of memberships) {
    const releases =
      cells.get(membership.experienceId) ?? new Map<string, Value[]>();
    const values = releases.get(membership.releaseId) ?? [];
    values.push(value(membership));
    releases.set(membership.releaseId, values);
    cells.set(membership.experienceId, releases);
  }
  return cells;
}

export function experienceFindingMemberships(
  observations: readonly ResolvedObservation[],
  identities: ReadonlyMap<string, string>,
): ExperienceCells<readonly string[]> {
  const memberships = observations
    .filter(({ record }) => record.outcome === "failed")
    .flatMap(({ record, findingSubjectKey }) => {
      const findingId = findingSubjectKey
        ? identities.get(findingSubjectKey)
        : undefined;
      return findingId
        ? record.experienceIds.map((experienceId) => ({
            experienceId,
            releaseId: record.releaseId,
            findingId,
          }))
        : [];
    });
  const byCell = groupByExperienceAndRelease(
    memberships,
    ({ findingId }) => findingId,
  );
  return new Map(
    [...byCell].map(([experienceId, releases]) => [
      experienceId,
      new Map(
        [...releases].map(([releaseId, ids]) => [releaseId, unique(ids)]),
      ),
    ]),
  );
}

function plannedScopesByCell(
  plannedExecutions: readonly PlannedExecution[],
  { experienceIds }: AttributionRules,
): ExperienceCells<readonly PlannedScope[]> {
  const memberships = plannedExecutions.flatMap((plannedExecution) => {
    const operationsById = new Map(
      plannedExecution.operations.map((operation) => [operation.id, operation]),
    );
    const operations = plannedExecution.operations
      .filter((operation) => operation.inScope)
      .flatMap((operation) =>
        experienceIds([operation.subjectId]).map((experienceId) => ({
          experienceId,
          operation,
        })),
      );
    const checks = plannedExecution.checks.flatMap((check) => {
      const operationIds =
        check.checkKind === focusRestoreCheckKind
          ? [check.targetOperationId, check.returningOperationId]
          : [check.checkpointOperationId];
      const operationSubjects = operationIds.flatMap((id) => {
        const operation = operationsById.get(id ?? "");
        return operation?.inScope ? [operation.subjectId] : [];
      });
      return experienceIds(operationSubjects).map((experienceId) => ({
        experienceId,
        check,
      }));
    });
    const audits = plannedExecution.auditScopes.flatMap((scope) => {
      const operationSubjects = scope.operationIds.flatMap((id) => {
        const operation = operationsById.get(id);
        return operation?.inScope ? [operation.subjectId] : [];
      });
      return experienceIds([...operationSubjects, ...scope.controlIds]).map(
        (experienceId) => ({ experienceId, scope }),
      );
    });
    const auditsByExperience = Map.groupBy(audits, (item) => item.experienceId);
    const operationsByExperience = Map.groupBy(
      operations,
      (item) => item.experienceId,
    );
    const checksByExperience = Map.groupBy(checks, (item) => item.experienceId);
    const scopedExperiences = new Set([
      ...operationsByExperience.keys(),
      ...checksByExperience.keys(),
      ...auditsByExperience.keys(),
    ]);
    return [...scopedExperiences].map((experienceId) => ({
      experienceId,
      releaseId: plannedExecution.releaseId,
      scope: {
        plannedExecution: {
          id: plannedExecution.id,
          expectationsKnown: plannedExecution.expectationsKnown,
        },
        operations: (operationsByExperience.get(experienceId) ?? []).map(
          ({ operation }) => operation,
        ),
        checks: (checksByExperience.get(experienceId) ?? []).map(
          ({ check }) => check,
        ),
        auditScopes: (auditsByExperience.get(experienceId) ?? []).map(
          ({ scope }) => scope,
        ),
      },
    }));
  });
  return groupByExperienceAndRelease(memberships, ({ scope }) => scope);
}

function diagnosticCodesByCell(
  diagnostics: readonly Diagnostic[],
  evaluationRoundId: string,
) {
  const memberships = diagnostics
    .filter(
      (diagnostic) =>
        diagnostic.evaluationRoundId === evaluationRoundId &&
        incompleteDiagnosticCodes.has(diagnostic.code),
    )
    .flatMap((diagnostic) => {
      const releaseId = diagnostic.releaseId;
      if (releaseId === undefined) return [];
      return (diagnostic.experienceIds ?? []).map((experienceId) => ({
        experienceId,
        releaseId,
        code: diagnostic.code,
      }));
    });
  return groupByExperienceAndRelease(memberships, ({ code }) => code);
}

/** Build indexes once, then retain only facts relevant to each declared cell. */
export function availabilityFactsByCell(
  { current, observations, diagnostics }: CurrentAvailabilityEvidence,
  { catalogue, releaseIds }: ExperienceReportScope,
  attribution: AttributionRules,
): ExperienceCells<ExperienceEvaluationEvidence> {
  const plannedByCell = plannedScopesByCell(
    current.plannedExecutions,
    attribution,
  );
  const codesByCell = diagnosticCodesByCell(
    diagnostics,
    current.evaluationRoundId,
  );
  const usable = observations
    .map(({ record }) => record)
    .filter(
      (record) =>
        record.evaluationRoundId === current.evaluationRoundId &&
        usableOutcomes.has(record.outcome),
    );
  const verifiedChecks = new Set(
    usable.flatMap((record) =>
      record.type === "check-result" ? [record.checkId] : [],
    ),
  );
  const completedAuditScopeIds = new Set(
    current.plannedExecutions.flatMap((plan) =>
      plan.auditScopes
        .filter((scope) =>
          current.executions.some(
            (execution) =>
              execution.plannedExecutionId === plan.id &&
              isAuditScopeComplete(scope, execution.auditCaptures),
          ),
        )
        .map((scope) => scope.id),
    ),
  );
  const usableByCell = groupByExperienceAndRelease(
    usable.flatMap((record) =>
      record.experienceIds.map((experienceId) => ({
        experienceId,
        releaseId: record.releaseId,
        observationId: record.id,
      })),
    ),
    ({ observationId }) => observationId,
  );
  const executedPlans = new Set(
    current.executions.map((execution) => execution.plannedExecutionId),
  );
  const reachedOperations = new Set(
    current.operations
      .filter((context) => usableOutcomes.has(context.operation.outcome))
      .flatMap((context) =>
        context.operation.planId ? [context.operation.planId] : [],
      ),
  );
  return new Map(
    catalogue.map((experience) => [
      experience.id,
      new Map(
        releaseIds.map((releaseId) => {
          const planned =
            plannedByCell.get(experience.id)?.get(releaseId) ?? [];
          const reachedPlannedExecutionIds = planned
            .map(({ plannedExecution }) => plannedExecution.id)
            .filter((id) => executedPlans.has(id));
          const reachedOperationIds = planned
            .flatMap(({ operations }) =>
              operations.map((operation) => operation.id),
            )
            .filter((id) => reachedOperations.has(id));
          // A check may be satisfied without this cell receiving usable attribution.
          const verifiedCheckIds = planned
            .flatMap(({ checks }) => checks.map((check) => check.id))
            .filter((id) => verifiedChecks.has(id));
          return [
            releaseId,
            {
              planned,
              reached: {
                plannedExecutionIds: new Set(reachedPlannedExecutionIds),
                operationIds: new Set(reachedOperationIds),
              },
              verified: {
                checkIds: new Set(verifiedCheckIds),
                completedAuditScopeIds: new Set(
                  planned
                    .flatMap((scope) => scope.auditScopes)
                    .filter((scope) => completedAuditScopeIds.has(scope.id))
                    .map((scope) => scope.id),
                ),
                hasUsableResult:
                  usableByCell.get(experience.id)?.has(releaseId) ?? false,
              },
              diagnosticCodes:
                codesByCell.get(experience.id)?.get(releaseId) ?? [],
            },
          ];
        }),
      ),
    ]),
  );
}

/** What was planned, reached and verified determines exactly what is missing. */
export function evaluateAvailabilityCell({
  planned,
  reached,
  verified,
  diagnosticCodes,
}: ExperienceEvaluationEvidence): CellAvailability {
  const reasons = new Set<string>();
  if (!planned.length) reasons.add("not-planned");
  let applicableChecks = 0;
  for (const { plannedExecution, operations, checks } of planned) {
    if (!plannedExecution.expectationsKnown)
      reasons.add("unknown-planned-scope");
    if (!reached.plannedExecutionIds.has(plannedExecution.id))
      reasons.add("missing-execution");
    for (const operation of operations)
      if (!reached.operationIds.has(operation.id))
        reasons.add("operation-not-reached");
    for (const check of checks) {
      if (check.applicability === "not-applicable") continue;
      applicableChecks++;
      if (check.applicability === "unknown")
        reasons.add("unknown-applicability");
      if (!verified.checkIds.has(check.id)) reasons.add("verification-gap");
    }
  }
  for (const scope of planned.flatMap((plan) => plan.auditScopes)) {
    if (scope.applicability === "not-applicable") continue;
    applicableChecks++;
    if (scope.applicability === "unknown") reasons.add("unknown-applicability");
    if (!verified.completedAuditScopeIds.has(scope.id))
      reasons.add("verification-gap");
  }
  if (!applicableChecks) reasons.add("no-applicable-checks");
  for (const code of diagnosticCodes) reasons.add(code);
  return {
    availability: !verified.hasUsableResult
      ? "not-evaluated"
      : reasons.size
        ? "partial"
        : "evaluated",
    reasons: [...reasons].sort(),
  };
}

export function experienceAvailability(
  evidence: CurrentAvailabilityEvidence,
  axes: ExperienceReportScope,
  attribution: AttributionRules,
): ExperienceCells<CellAvailability> {
  const facts = availabilityFactsByCell(evidence, axes, attribution);
  return new Map(
    [...facts].map(([experienceId, releases]) => [
      experienceId,
      new Map(
        [...releases].map(([releaseId, cell]) => [
          releaseId,
          evaluateAvailabilityCell(cell),
        ]),
      ),
    ]),
  );
}

export function experienceJourneys(
  {
    operations,
    plannedExecutions,
  }: Pick<CurrentRoundFacts, "operations" | "plannedExecutions">,
  { experienceIds }: AttributionRules,
): ReadonlyMap<string, readonly string[]> {
  const auditScopesByPlan = new Map(
    plannedExecutions.map((plan) => [
      plan.id,
      plan.auditScopes.flatMap((scope) =>
        scope.operationIds.map((operationId) => ({
          operationId,
          controlIds: scope.controlIds,
        })),
      ),
    ]),
  );
  const memberships = operations
    .filter(
      (context) =>
        context.operation.inScope &&
        context.operation.outcome !== "not-executed",
    )
    .flatMap((context) => {
      const controls = (
        auditScopesByPlan.get(context.plannedExecution.id) ?? []
      )
        .filter((scope) => scope.operationId === context.operation.planId)
        .flatMap((scope) => scope.controlIds);
      return experienceIds([context.operation.subjectId, ...controls]).map(
        (experienceId) => ({
          experienceId,
          journeyId: context.segment.journeyId,
        }),
      );
    });
  return new Map(
    [...Map.groupBy(memberships, (membership) => membership.experienceId)].map(
      ([experienceId, associated]) => [
        experienceId,
        unique(associated.map((membership) => membership.journeyId)),
      ],
    ),
  );
}

/** Join independently calculated relations in authored row and release order. */
export function projectExperiences(
  { catalogue, releaseIds }: ExperienceReportScope,
  { findings, availability, journeys }: ExperienceRelations,
) {
  return catalogue.map((experience) => {
    const journeyIds = [...(journeys.get(experience.id) ?? [])];
    const releases = Object.fromEntries(
      releaseIds.map((releaseId): [string, Cell] => {
        const coverage = availability.get(experience.id)!.get(releaseId)!;
        const findingIds = [
          ...(findings.get(experience.id)?.get(releaseId) ?? []),
        ];
        return [
          releaseId,
          {
            ...coverage,
            findingIds,
            findingCount:
              coverage.availability === "not-evaluated"
                ? null
                : findingIds.length,
          },
        ];
      }),
    );
    return {
      experienceId: experience.id,
      label: experience.label,
      journeyIds,
      journeyCount: journeyIds.length,
      releases,
    };
  });
}
