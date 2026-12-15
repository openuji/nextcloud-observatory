import { unique } from "./canonical.js";
import { usableOutcomes } from "./normalize.js";
import type { ExperienceLookup, ExperienceMembership } from "./normalize.js";
import type { ResolvedObservation } from "./observations.js";
import { incompleteDiagnosticCodes } from "./observations.js";
import type { CurrentCycleFacts } from "./selection.js";
import type { Check, ExperienceCatalogue, Method, Slot } from "./schema.js";
import type {
  Cell,
  Diagnostic,
  OperationContext,
} from "./types.js";

interface PlannedScope {
  readonly slot: Readonly<Slot>;
  readonly operations: Readonly<Slot["operations"]>;
  readonly checks: readonly Check[];
}
type ExperienceCells<Value> = ReadonlyMap<string, ReadonlyMap<string, Value>>;
type CellAvailability = Pick<Cell, "availability" | "reasons">;

/** Keep the two cell axes separate; IDs may contain any delimiter. */
function groupByExperienceAndRelease<
  Membership extends { experienceId: string; releaseId: string },
>(memberships: readonly Membership[]) {
  const byExperience = Map.groupBy(
    memberships,
    (membership) => membership.experienceId,
  );
  return new Map(
    [...byExperience].map(([experienceId, associated]) => [
      experienceId,
      Map.groupBy(associated, (membership) => membership.releaseId),
    ]),
  );
}

export function experienceFindingMemberships(
  observations: readonly ResolvedObservation[],
  identities: ReadonlyMap<string, string>,
): ExperienceCells<readonly string[]> {
  const memberships = observations
    .filter(({ record }) => record.outcome === "failed")
    .flatMap(({ record, candidate }) => {
      const findingId = candidate ? identities.get(candidate.key) : undefined;
      return findingId
        ? record.experienceIds.map((experienceId) => ({
            experienceId,
            releaseId: record.releaseId,
            findingId,
          }))
        : [];
    });
  return new Map(
    [...groupByExperienceAndRelease(memberships)].map(([experienceId, releases]) => [
      experienceId,
      new Map([...releases].map(([releaseId, associated]) => [
        releaseId, unique(associated.map(({ findingId }) => findingId)),
      ])),
    ]),
  );
}

function plannedScopesByCell(
  slots: readonly Slot[],
  methods: ReadonlyMap<string, Method>,
  experienceIds: ExperienceLookup,
) {
  const memberships = slots.flatMap((slot) => {
    const operationsById = new Map(
      slot.operations.map((operation) => [operation.id, operation]),
    );
    const operations = slot.operations
      .filter((operation) => operation.inScope)
      .flatMap((operation) =>
        experienceIds([operation.subjectId])
          .map((experienceId) => ({ experienceId, operation })),
      );
    const checks = slot.checks.flatMap((check) => {
      const method = methods.get(check.methodId)!;
      const operationIds =
        method.kind === "focus-restoration"
          ? Object.values(check.roleOperationIds)
          : [check.atOperationId, ...check.targetOperationIds];
      const operationSubjects = operationIds
        .map((id) => operationsById.get(id)!)
        .filter((operation) => operation.inScope)
        .map((operation) => operation.subjectId);
      const controlSubjects =
        method.kind === "axe" && check.roles.control
          ? [check.roles.control]
          : [];
      return experienceIds([...operationSubjects, ...controlSubjects])
        .map((experienceId) => ({ experienceId, check }));
    });
    const operationsByExperience = Map.groupBy(
      operations,
      (membership) => membership.experienceId,
    );
    const checksByExperience = Map.groupBy(
      checks,
      (membership) => membership.experienceId,
    );
    const scopedExperiences = new Set([
      ...operationsByExperience.keys(),
      ...checksByExperience.keys(),
    ]);
    return [...scopedExperiences].map((experienceId) => ({
      experienceId,
      releaseId: slot.releaseId,
      scope: {
        slot,
        operations: (operationsByExperience.get(experienceId) ?? []).map(
          (membership) => membership.operation,
        ),
        checks: (checksByExperience.get(experienceId) ?? []).map(
          (membership) => membership.check,
        ),
      },
    }));
  });
  return groupByExperienceAndRelease(memberships);
}

function diagnosticReasonsByCell(
  diagnostics: readonly Diagnostic[],
  cycleId: string,
) {
  const memberships = diagnostics
    .filter(
      (diagnostic) =>
        diagnostic.cycleId === cycleId &&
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
  return groupByExperienceAndRelease(memberships);
}

/** Completeness follows the explicit plan independently of finding membership. */
export function completenessReasons(
  scopes: readonly PlannedScope[],
  executedSlots: ReadonlySet<string>,
  reachedOperations: ReadonlySet<string>,
  verifiedChecks: ReadonlySet<string>,
  diagnosticCodes: readonly string[],
): string[] {
  const reasons = new Set<string>();
  if (!scopes.length) reasons.add("not-planned");
  let applicableChecks = 0;
  for (const { slot, operations, checks } of scopes) {
    if (!slot.expectationsKnown) reasons.add("unknown-planned-scope");
    if (!executedSlots.has(slot.id)) reasons.add("missing-execution");
    for (const operation of operations)
      if (!reachedOperations.has(operation.id))
        reasons.add("operation-not-reached");
    for (const check of checks) {
      if (check.applicability === "not-applicable") continue;
      applicableChecks++;
      if (check.applicability === "unknown")
        reasons.add("unknown-applicability");
      if (!verifiedChecks.has(check.id)) reasons.add("verification-gap");
    }
  }
  if (!applicableChecks) reasons.add("no-applicable-checks");
  for (const code of diagnosticCodes) reasons.add(code);
  return [...reasons].sort();
}

export function experienceAvailability(
  current: CurrentCycleFacts,
  observations: readonly ResolvedObservation[],
  diagnostics: readonly Diagnostic[],
  membership: ExperienceMembership,
  methods: ReadonlyMap<string, Method>,
  releaseIds: readonly string[],
): ExperienceCells<CellAvailability> {
  const scopes = plannedScopesByCell(current.slots, methods, membership.experienceIds);
  const records = observations.map(({ record }) => record);
  const diagnosticReasons = diagnosticReasonsByCell(
    diagnostics,
    current.cycleId,
  );
  const usable = records.filter((record) => usableOutcomes.has(record.outcome));
  const verifiedChecks = new Set(
    usable.flatMap((record) => (record.checkId ? [record.checkId] : [])),
  );
  const exercisedExperiences = usable.flatMap((record) =>
    record.experienceIds.map((experienceId) => ({
      experienceId,
      releaseId: record.releaseId,
    })),
  );
  const usableByCell = groupByExperienceAndRelease(exercisedExperiences);
  const executedSlots = new Set(
    current.executions.map((execution) => execution.slotId),
  );
  const reachedOperations = new Set(
    current.operations
      .filter((context) => usableOutcomes.has(context.operation.outcome))
      .flatMap((context) =>
        context.operation.planId ? [context.operation.planId] : [],
      ),
  );
  return new Map(
    membership.catalogue.experiences.map((experience) => [
      experience.id,
      new Map(
        releaseIds.map((releaseId) => {
          const reasons = completenessReasons(
            (scopes.get(experience.id)?.get(releaseId) ?? []).map(
              (membership) => membership.scope,
            ),
            executedSlots,
            reachedOperations,
            verifiedChecks,
            (diagnosticReasons.get(experience.id)?.get(releaseId) ?? []).map(
              (membership) => membership.code,
            ),
          );
          const availability: Cell["availability"] = !usableByCell
            .get(experience.id)
            ?.has(releaseId)
            ? "not-evaluated"
            : reasons.length
              ? "partial"
              : "evaluated";
          return [releaseId, { availability, reasons }];
        }),
      ),
    ]),
  );
}

export function experienceJourneys(
  operations: readonly OperationContext[],
  slots: readonly Slot[],
  methods: ReadonlyMap<string, Method>,
  experienceIds: ExperienceLookup,
): ReadonlyMap<string, readonly string[]> {
  const axeChecksBySlot = new Map(
    slots.map((slot) => [
      slot.id,
      Map.groupBy(
        slot.checks.filter(
          (check) => methods.get(check.methodId)!.kind === "axe",
        ),
        (check) => check.roleOperationIds.control,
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
      const checks =
        axeChecksBySlot.get(context.slot.id)?.get(context.operation.planId) ??
        [];
      const controls = checks.flatMap((check) =>
        check.roles.control ? [check.roles.control] : [],
      );
      return experienceIds([context.operation.subjectId, ...controls])
        .map((experienceId) => ({
          experienceId,
          journeyId: context.segment.journeyId,
        }));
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
  catalogue: readonly Pick<ExperienceCatalogue["experiences"][number], "id" | "label">[],
  releaseIds: readonly string[],
  findingsByCell: ExperienceCells<readonly string[]>,
  availabilityByCell: ExperienceCells<CellAvailability>,
  journeysByExperience: ReadonlyMap<string, readonly string[]>,
) {
  return catalogue.map((experience) => {
    const journeyIds = [...(journeysByExperience.get(experience.id) ?? [])];
    const releases = Object.fromEntries(
      releaseIds.map((releaseId): [string, Cell] => {
        const coverage = availabilityByCell.get(experience.id)!.get(releaseId)!;
        const findingIds = [...(findingsByCell.get(experience.id)?.get(releaseId) ?? [])];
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
