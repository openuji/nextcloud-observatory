import { unique } from "./canonical.js";
import { usableOutcomes } from "./normalize.js";
import { incompleteDiagnosticCodes } from "./observations.js";
import type { AttributionRules, ResolvedObservation } from "./observations.js";
import type { CurrentCycleFacts } from "./execution-view.js";
import type { Check, ExperienceCatalogue, Slot } from "./schema.js";
import type { Cell, Diagnostic } from "./types.js";

interface PlannedScope {
  readonly slot: Readonly<Pick<Slot, "id" | "expectationsKnown">>;
  readonly operations: Readonly<Slot["operations"]>;
  readonly checks: readonly Check[];
}
type ExperienceCells<Value> = ReadonlyMap<string, ReadonlyMap<string, Value>>;
type CellAvailability = Pick<Cell, "availability" | "reasons">;

export interface ExperienceAxes {
  readonly catalogue: readonly Pick<
    ExperienceCatalogue["experiences"][number], "id" | "label"
  >[];
  readonly releaseIds: readonly string[];
}
export interface CurrentAvailabilityEvidence {
  readonly current: CurrentCycleFacts;
  readonly observations: readonly ResolvedObservation[];
  readonly diagnostics: readonly Diagnostic[];
}
export interface CellAvailabilityFacts {
  readonly planned: readonly PlannedScope[];
  readonly reached: {
    readonly slotIds: ReadonlySet<string>;
    readonly operationIds: ReadonlySet<string>;
  };
  readonly verified: {
    readonly checkIds: ReadonlySet<string>;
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
    const releases = cells.get(membership.experienceId) ??
      new Map<string, Value[]>();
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
    .flatMap(({ record, candidate }) => {
      const findingId = candidate ? identities.get(candidate.key) : undefined;
      return findingId
        ? record.experienceIds.map((experienceId) => ({
            experienceId, releaseId: record.releaseId, findingId,
          }))
        : [];
    });
  const byCell = groupByExperienceAndRelease(
    memberships, ({ findingId }) => findingId,
  );
  return new Map([...byCell].map(([experienceId, releases]) => [
    experienceId,
    new Map([...releases].map(([releaseId, ids]) => [releaseId, unique(ids)])),
  ]));
}

function plannedScopesByCell(
  slots: readonly Slot[],
  { methods, experienceIds }: AttributionRules,
): ExperienceCells<readonly PlannedScope[]> {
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
      operations, (item) => item.experienceId,
    );
    const checksByExperience = Map.groupBy(checks, (item) => item.experienceId);
    const scopedExperiences = new Set([
      ...operationsByExperience.keys(), ...checksByExperience.keys(),
    ]);
    return [...scopedExperiences].map((experienceId) => ({
      experienceId,
      releaseId: slot.releaseId,
      scope: {
        slot: { id: slot.id, expectationsKnown: slot.expectationsKnown },
        operations: (operationsByExperience.get(experienceId) ?? [])
          .map(({ operation }) => operation),
        checks: (checksByExperience.get(experienceId) ?? []).map(({ check }) => check),
      },
    }));
  });
  return groupByExperienceAndRelease(memberships, ({ scope }) => scope);
}

function diagnosticCodesByCell(diagnostics: readonly Diagnostic[], cycleId: string) {
  const memberships = diagnostics
    .filter((diagnostic) =>
      diagnostic.cycleId === cycleId && incompleteDiagnosticCodes.has(diagnostic.code),
    )
    .flatMap((diagnostic) => {
      const releaseId = diagnostic.releaseId;
      if (releaseId === undefined) return [];
      return (diagnostic.experienceIds ?? []).map((experienceId) => ({
        experienceId, releaseId, code: diagnostic.code,
      }));
    });
  return groupByExperienceAndRelease(memberships, ({ code }) => code);
}

/** Build indexes once, then retain only facts relevant to each declared cell. */
export function availabilityFactsByCell(
  { current, observations, diagnostics }: CurrentAvailabilityEvidence,
  { catalogue, releaseIds }: ExperienceAxes,
  attribution: AttributionRules,
): ExperienceCells<CellAvailabilityFacts> {
  const plannedByCell = plannedScopesByCell(current.slots, attribution);
  const codesByCell = diagnosticCodesByCell(diagnostics, current.cycleId);
  const usable = observations
    .map(({ record }) => record)
    .filter((record) =>
      record.cycleId === current.cycleId && usableOutcomes.has(record.outcome),
    );
  const verifiedChecks = new Set(
    usable.flatMap((record) => record.checkId ? [record.checkId] : []),
  );
  const usableByCell = groupByExperienceAndRelease(
    usable.flatMap((record) => record.experienceIds.map((experienceId) => ({
      experienceId, releaseId: record.releaseId, observationId: record.id,
    }))),
    ({ observationId }) => observationId,
  );
  const executedSlots = new Set(
    current.executions.map((execution) => execution.slotId),
  );
  const reachedOperations = new Set(
    current.operations
      .filter((context) => usableOutcomes.has(context.operation.outcome))
      .flatMap((context) => context.operation.planId ? [context.operation.planId] : []),
  );
  return new Map(catalogue.map((experience) => [
    experience.id,
    new Map(releaseIds.map((releaseId) => {
      const planned = plannedByCell.get(experience.id)?.get(releaseId) ?? [];
      const reachedSlotIds = planned.map(({ slot }) => slot.id)
        .filter((id) => executedSlots.has(id));
      const reachedOperationIds = planned.flatMap(({ operations }) =>
        operations.map((operation) => operation.id),
      ).filter((id) => reachedOperations.has(id));
      // A check may be satisfied without this cell receiving usable attribution.
      const verifiedCheckIds = planned
        .flatMap(({ checks }) => checks.map((check) => check.id))
        .filter((id) => verifiedChecks.has(id));
      return [releaseId, {
        planned,
        reached: {
          slotIds: new Set(reachedSlotIds),
          operationIds: new Set(reachedOperationIds),
        },
        verified: {
          checkIds: new Set(verifiedCheckIds),
          hasUsableResult: usableByCell.get(experience.id)?.has(releaseId) ?? false,
        },
        diagnosticCodes: codesByCell.get(experience.id)?.get(releaseId) ?? [],
      }];
    })),
  ]));
}

/** What was planned, reached and verified determines exactly what is missing. */
export function evaluateAvailabilityCell({
  planned, reached, verified, diagnosticCodes,
}: CellAvailabilityFacts): CellAvailability {
  const reasons = new Set<string>();
  if (!planned.length) reasons.add("not-planned");
  let applicableChecks = 0;
  for (const { slot, operations, checks } of planned) {
    if (!slot.expectationsKnown) reasons.add("unknown-planned-scope");
    if (!reached.slotIds.has(slot.id)) reasons.add("missing-execution");
    for (const operation of operations)
      if (!reached.operationIds.has(operation.id))
        reasons.add("operation-not-reached");
    for (const check of checks) {
      if (check.applicability === "not-applicable") continue;
      applicableChecks++;
      if (check.applicability === "unknown") reasons.add("unknown-applicability");
      if (!verified.checkIds.has(check.id)) reasons.add("verification-gap");
    }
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
  axes: ExperienceAxes,
  attribution: AttributionRules,
): ExperienceCells<CellAvailability> {
  const facts = availabilityFactsByCell(evidence, axes, attribution);
  return new Map([...facts].map(([experienceId, releases]) => [
    experienceId,
    new Map([...releases].map(([releaseId, cell]) => [
      releaseId, evaluateAvailabilityCell(cell),
    ])),
  ]));
}

export function experienceJourneys(
  { operations, slots }: Pick<CurrentCycleFacts, "operations" | "slots">,
  { methods, experienceIds }: AttributionRules,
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
  { catalogue, releaseIds }: ExperienceAxes,
  { findings, availability, journeys }: ExperienceRelations,
) {
  return catalogue.map((experience) => {
    const journeyIds = [...(journeys.get(experience.id) ?? [])];
    const releases = Object.fromEntries(releaseIds.map((releaseId): [string, Cell] => {
      const coverage = availability.get(experience.id)!.get(releaseId)!;
      const findingIds = [...(findings.get(experience.id)?.get(releaseId) ?? [])];
      return [releaseId, {
        ...coverage,
        findingIds,
        findingCount: coverage.availability === "not-evaluated" ? null : findingIds.length,
      }];
    }));
    return {
      experienceId: experience.id,
      label: experience.label,
      journeyIds,
      journeyCount: journeyIds.length,
      releases,
    };
  });
}
