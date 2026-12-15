import { unique } from "./canonical.js";
import { usableOutcomes } from "./normalize.js";
import type { PreparedInput } from "./normalize.js";
import type { CollectedEvidence } from "./observations.js";
import type { buildFindings } from "./findings.js";
import type { Check, Cycle, Slot } from "./schema.js";
import type { Cell, OperationContext } from "./types.js";

export function buildExperiences(
  data: PreparedInput,
  evidence: CollectedEvidence,
  selected: Cycle,
  releaseIds: string[],
  findings: ReturnType<typeof buildFindings>,
) {
  const { records, keys, diagnostics } = evidence;
  const { summaries, details } = findings;
  const currentRecords = records.filter((o) => o.cycleId === selected.id);
  const scopedPlanOps = (slot: Slot, experienceId: string) =>
    slot.operations.filter(
      (o) =>
        o.inScope && data.experienceIds([o.subjectId]).includes(experienceId),
    );
  const relevantCheck = (slot: Slot, check: Check, experienceId: string) => {
    if (
      data.methods.get(check.methodId)!.kind === "axe" &&
      check.roles.control &&
      data.experienceIds([check.roles.control]).includes(experienceId)
    )
      return true;
    const ids =
      data.methods.get(check.methodId)!.kind === "focus-restoration"
        ? Object.values(check.roleOperationIds)
        : [check.atOperationId, ...check.targetOperationIds];
    return slot.operations.some(
      (op) =>
        op.inScope &&
        ids.includes(op.id) &&
        data.experienceIds([op.subjectId]).includes(experienceId),
    );
  };
  const operationExperiences = (actual: OperationContext): string[] => {
    const controls = actual.slot.checks
      .filter(
        (check) =>
          data.methods.get(check.methodId)!.kind === "axe" &&
          check.roleOperationIds.control === actual.operation.planId,
      )
      .flatMap((check) => (check.roles.control ? [check.roles.control] : []));
    return data.experienceIds([actual.operation.subjectId, ...controls]);
  };
  const cell = (experienceId: string, releaseId: string): Cell => {
    const scopedRecords = currentRecords.filter(
      (o) =>
        o.releaseId === releaseId && o.experienceIds.includes(experienceId),
    );
    const usable = scopedRecords.some((o) => usableOutcomes.has(o.outcome));
    const reasons = new Set<string>();
    const slots = selected.slots.filter(
      (s) =>
        s.releaseId === releaseId &&
        (scopedPlanOps(s, experienceId).length ||
          s.checks.some((c) => relevantCheck(s, c, experienceId))),
    );
    if (!slots.length) reasons.add("not-planned");
    let applicableChecks = 0;
    for (const slot of slots) {
      const executions = selected.executions.filter(
        (e) => e.slotId === slot.id,
      );
      if (!slot.expectationsKnown) reasons.add("unknown-planned-scope");
      if (!executions.length) reasons.add("missing-execution");
      const actualOps = [...data.operations.values()].filter(
        (o) => o.cycle.id === selected.id && o.slot.id === slot.id,
      );
      for (const op of scopedPlanOps(slot, experienceId))
        if (
          !actualOps.some(
            (o) =>
              o.operation.planId === op.id &&
              ["passed", "failed"].includes(o.operation.outcome),
          )
        )
          reasons.add("operation-not-reached");
      for (const check of slot.checks.filter((c) =>
        relevantCheck(slot, c, experienceId),
      )) {
        if (check.applicability === "not-applicable") continue;
        applicableChecks++;
        if (check.applicability === "unknown")
          reasons.add("unknown-applicability");
        if (
          !currentRecords.some(
            (o) => o.checkId === check.id && usableOutcomes.has(o.outcome),
          )
        )
          reasons.add("verification-gap");
      }
    }
    if (!applicableChecks) reasons.add("no-applicable-checks");
    for (const diagnostic of diagnostics.filter(
      (d) =>
        d.cycleId === selected.id &&
        d.releaseId === releaseId &&
        d.experienceIds?.includes(experienceId),
    )) {
      if (
        [
          "uncorrelated-failure",
          "invalid-result",
          "unattributed-observation",
        ].includes(diagnostic.code)
      )
        reasons.add(diagnostic.code);
    }
    const findingIds = summaries
      .filter((s) =>
        currentRecords.some(
          (o) =>
            o.outcome === "failed" &&
            o.releaseId === releaseId &&
            o.experienceIds.includes(experienceId) &&
            keys.get(o.id) === details[s.id]!.semanticSubject.candidateKey,
        ),
      )
      .map((s) => s.id)
      .sort();
    return {
      availability: !usable
        ? "not-evaluated"
        : reasons.size
          ? "partial"
          : "evaluated",
      findingIds,
      findingCount: usable ? findingIds.length : null,
      reasons: [...reasons].sort(),
    };
  };
  const experienceRows = data.experiences.experiences.map((e) => {
    const journeyIds = unique(
      [...data.operations.values()]
        .filter(
          (o) =>
            o.cycle.id === selected.id &&
            o.operation.inScope &&
            o.operation.outcome !== "not-executed" &&
            operationExperiences(o).includes(e.id),
        )
        .map((o) => o.segment.journeyId),
    );
    return {
      experienceId: e.id,
      label: e.label,
      journeyIds,
      journeyCount: journeyIds.length,
      releases: Object.fromEntries(releaseIds.map((r) => [r, cell(e.id, r)])),
    };
  });
  return experienceRows;
}
