import { unique } from "./canonical.js";
import { usableOutcomes } from "./normalize.js";
import type { PreparedInput } from "./normalize.js";
import type { CollectedEvidence } from "./observations.js";
import { incompleteDiagnosticCodes } from "./observations.js";
import type { FindingCatalogue } from "./findings.js";
import type { SelectedEvaluation } from "./selection.js";
import type { Check, Slot } from "./schema.js";
import type {
  Cell,
  Diagnostic,
  ObservationRecord,
  OperationContext,
} from "./types.js";

interface PlannedScope {
  readonly slot: Readonly<Slot>;
  readonly operations: Readonly<Slot["operations"]>;
  readonly checks: readonly Check[];
}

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

function findingMembershipsByCell(
  records: readonly ObservationRecord[],
  keys: ReadonlyMap<string, string>,
  idsByCandidateKey: FindingCatalogue["idsByCandidateKey"],
) {
  const memberships = records
    .filter((record) => record.outcome === "failed")
    .flatMap((record) => {
      const key = keys.get(record.id);
      const findingId = key ? idsByCandidateKey.get(key) : undefined;
      return findingId
        ? record.experienceIds.map((experienceId) => ({
            experienceId,
            releaseId: record.releaseId,
            findingId,
          }))
        : [];
    });
  return groupByExperienceAndRelease(memberships);
}

function plannedScopesByCell(data: PreparedInput, slots: readonly Slot[]) {
  const memberships = slots.flatMap((slot) => {
    const operationsById = new Map(
      slot.operations.map((operation) => [operation.id, operation]),
    );
    const operations = slot.operations
      .filter((operation) => operation.inScope)
      .flatMap((operation) =>
        data
          .experienceIds([operation.subjectId])
          .map((experienceId) => ({ experienceId, operation })),
      );
    const checks = slot.checks.flatMap((check) => {
      const method = data.methods.get(check.methodId)!;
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
      return data
        .experienceIds([...operationSubjects, ...controlSubjects])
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
    const experienceIds = new Set([
      ...operationsByExperience.keys(),
      ...checksByExperience.keys(),
    ]);
    return [...experienceIds].map((experienceId) => ({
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

function evaluatePlannedScope(
  data: PreparedInput,
  records: readonly ObservationRecord[],
  diagnostics: readonly Diagnostic[],
  selection: SelectedEvaluation,
  operations: readonly OperationContext[],
) {
  const scopes = plannedScopesByCell(data, selection.current.slots);
  const diagnosticReasons = diagnosticReasonsByCell(
    diagnostics,
    selection.current.id,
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
    selection.current.executions.map((execution) => execution.slotId),
  );
  const reachedOperations = new Set(
    operations
      .filter((context) => usableOutcomes.has(context.operation.outcome))
      .flatMap((context) =>
        context.operation.planId ? [context.operation.planId] : [],
      ),
  );
  return new Map(
    data.experiences.experiences.map((experience) => [
      experience.id,
      new Map(
        selection.releaseIds.map((releaseId) => {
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

function journeyMemberships(
  data: PreparedInput,
  slots: readonly Slot[],
  operations: readonly OperationContext[],
) {
  const axeChecksBySlot = new Map(
    slots.map((slot) => [
      slot.id,
      Map.groupBy(
        slot.checks.filter(
          (check) => data.methods.get(check.methodId)!.kind === "axe",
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
      return data
        .experienceIds([context.operation.subjectId, ...controls])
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

export function buildExperiences(
  data: PreparedInput,
  evidence: CollectedEvidence,
  selection: SelectedEvaluation,
  findings: FindingCatalogue,
) {
  const records = evidence.records.filter(
    (record) => record.cycleId === selection.current.id,
  );
  const operations = data.operationsByCycle.get(selection.current.id) ?? [];
  const findingsByCell = findingMembershipsByCell(
    records,
    evidence.keys,
    findings.idsByCandidateKey,
  );
  const availabilityByCell = evaluatePlannedScope(
    data,
    records,
    evidence.diagnostics,
    selection,
    operations,
  );
  const journeysByExperience = journeyMemberships(
    data,
    selection.current.slots,
    operations,
  );
  return data.experiences.experiences.map((experience) => {
    const journeyIds = journeysByExperience.get(experience.id) ?? [];
    const releases = Object.fromEntries(
      selection.releaseIds.map((releaseId): [string, Cell] => {
        const coverage = availabilityByCell.get(experience.id)!.get(releaseId)!;
        const memberships =
          findingsByCell.get(experience.id)?.get(releaseId) ?? [];
        const findingIds = unique(
          memberships.map((membership) => membership.findingId),
        );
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
