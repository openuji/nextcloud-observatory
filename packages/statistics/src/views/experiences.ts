import {
  collectRoundCheckResults,
  type RoundCheckResult,
} from "../helpers/check-results.js";
import {
  FOCUS_RESTORE_CHECK_KIND,
  createFindingAliasMap,
  findingSlug,
  findingSubjectKey,
  focusFindingSubject,
  registerFindingSlug,
} from "../helpers/finding-identity.js";
import { selectEvaluationRounds } from "../helpers/rounds.js";
import {
  createExperienceLookup,
  createSubjectRegistry,
  type ExperienceLookup,
} from "../helpers/subjects.js";
import type {
  EvaluationRound,
  Experience,
  ExperienceCell,
  ExperiencesView,
  PlannedCheck,
  PlannedExecution,
  PlannedOperation,
  RawEvaluationData,
  ReportSelection,
} from "../types.js";

interface CellTally {
  findingSlugs: Set<string>;
  hasUsableResult: boolean;
  incomplete: boolean;
}

interface PlannedCellScope {
  plannedExecution: PlannedExecution;
  operations: PlannedOperation[];
  checks: PlannedCheck[];
}

interface PlannedCoverage {
  plannedByCell: Map<string, Map<string, PlannedCellScope[]>>;
  executedPlanIds: Set<string>;
  reachedOperationIds: Set<string>;
  verifiedCheckIds: Set<string>;
}

/**
 * Generate the experience-by-release overview table for the selected round.
 * Each cell counts distinct findings manifested in that (experience, release)
 * during the current round, distinguishing evaluated, partial, and not-evaluated.
 */
export function generateExperiences(
  raw: RawEvaluationData,
  experiences: readonly Experience[],
  report: ReportSelection,
): ExperiencesView {
  const { current, releaseIds, asOf, productId } = selectEvaluationRounds(
    raw,
    report,
  );
  const subjects = createSubjectRegistry(raw.subjects, raw.subjectAliases);
  const experienceIdsFor = createExperienceLookup(experiences, subjects);
  const aliasMap = createFindingAliasMap(raw.findingAliases);

  const checkResults = collectRoundCheckResults(
    current,
    asOf,
    subjects,
    experienceIdsFor,
  );
  const tallies = tallyCurrentCells(
    experiences,
    releaseIds,
    checkResults,
    productId,
    aliasMap,
  );
  const coverage = measurePlannedCoverage(
    current,
    checkResults,
    experienceIdsFor,
  );

  return {
    releases: [...releaseIds],
    experiences: experiences.map((experience) => ({
      id: experience.id,
      label: experience.label,
      releases: buildReleaseCells(experience.id, releaseIds, tallies, coverage),
    })),
  };
}

function initCellTallies(
  experiences: readonly Experience[],
  releaseIds: readonly string[],
): Map<string, Map<string, CellTally>> {
  const tallies = new Map<string, Map<string, CellTally>>();
  for (const experience of experiences) {
    const byRelease = new Map<string, CellTally>();
    for (const releaseId of releaseIds) {
      byRelease.set(releaseId, {
        findingSlugs: new Set(),
        hasUsableResult: false,
        incomplete: false,
      });
    }
    tallies.set(experience.id, byRelease);
  }
  return tallies;
}

function updateCells(
  tallies: ReadonlyMap<string, ReadonlyMap<string, CellTally>>,
  experienceIds: readonly string[],
  releaseId: string,
  apply: (cell: CellTally) => void,
): void {
  for (const experienceId of experienceIds) {
    const cell = tallies.get(experienceId)?.get(releaseId);
    if (cell) apply(cell);
  }
}

function recordResultInCells(
  item: RoundCheckResult,
  tallies: ReadonlyMap<string, ReadonlyMap<string, CellTally>>,
  productId: string,
  aliasMap: ReadonlyMap<string, string>,
  slugToKey: Map<string, string>,
): void {
  if (!item.valid || !item.supported) {
    updateCells(tallies, item.possibleExperienceIds, item.releaseId, (cell) => {
      cell.incomplete = true;
    });
    return;
  }

  const diagnosticTargets =
    item.experienceIds.length > 0
      ? item.experienceIds
      : item.possibleExperienceIds;

  if (!item.hasReturningOperation || item.experienceIds.length === 0) {
    updateCells(tallies, diagnosticTargets, item.releaseId, (cell) => {
      cell.incomplete = true;
    });
  }

  if (item.outcome === "passed" || item.outcome === "failed") {
    updateCells(tallies, item.experienceIds, item.releaseId, (cell) => {
      cell.hasUsableResult = true;
    });
  }

  if (item.outcome !== "failed") return;

  const subject = focusFindingSubject(productId, {
    checkKind: item.result.checkKind,
    invokingTransitionId: item.invokingTransitionId,
    returningTransitionId: item.returningTransitionId,
    invokingModalityId: item.invokingModalityId,
    returningModalityId: item.returningModalityId,
  });
  if (!subject) {
    // Uncorrelated failure: cannot fabricate a finding and cell cannot be complete.
    updateCells(tallies, diagnosticTargets, item.releaseId, (cell) => {
      cell.incomplete = true;
    });
    return;
  }

  const slug = findingSlug(subject, aliasMap);
  registerFindingSlug(slugToKey, slug, findingSubjectKey(subject));
  updateCells(tallies, item.experienceIds, item.releaseId, (cell) => {
    cell.findingSlugs.add(slug);
  });
}

function tallyCurrentCells(
  experiences: readonly Experience[],
  releaseIds: readonly string[],
  checkResults: readonly RoundCheckResult[],
  productId: string,
  aliasMap: ReadonlyMap<string, string>,
): Map<string, Map<string, CellTally>> {
  const tallies = initCellTallies(experiences, releaseIds);
  const slugToKey = new Map<string, string>();

  for (const item of checkResults) {
    recordResultInCells(item, tallies, productId, aliasMap, slugToKey);
  }

  return tallies;
}

function measurePlannedCoverage(
  round: EvaluationRound,
  checkResults: readonly RoundCheckResult[],
  experienceIdsFor: ExperienceLookup,
): PlannedCoverage {
  const executedPlanIds = new Set(
    round.executions.map((execution) => execution.plannedExecutionId),
  );
  const reachedOperationIds = collectReachedPlannedOperations(round);
  const verifiedCheckIds = new Set(
    checkResults
      .filter(
        (item) =>
          item.valid &&
          item.supported &&
          (item.outcome === "passed" || item.outcome === "failed"),
      )
      .map((item) => item.check.id),
  );
  const plannedByCell = groupPlannedScopeByCell(
    round.plannedExecutions,
    experienceIdsFor,
  );

  return {
    plannedByCell,
    executedPlanIds,
    reachedOperationIds,
    verifiedCheckIds,
  };
}

function collectReachedPlannedOperations(round: EvaluationRound): Set<string> {
  const operations = round.executions.flatMap((execution) =>
    execution.segments.flatMap((segment) =>
      segment.paths.flatMap((path) => path.operations),
    ),
  );
  const reached = new Set<string>();
  for (const op of operations) {
    if (op.planId && (op.outcome === "passed" || op.outcome === "failed")) {
      reached.add(op.planId);
    }
  }
  return reached;
}

function groupPlannedScopeByCell(
  plannedExecutions: readonly PlannedExecution[],
  experienceIdsFor: ExperienceLookup,
): Map<string, Map<string, PlannedCellScope[]>> {
  const byCell = new Map<string, Map<string, PlannedCellScope[]>>();

  for (const plan of plannedExecutions) {
    const plannedOpById = new Map(plan.operations.map((op) => [op.id, op]));
    const opsByExp = groupPlannedOperationsByExperience(
      plan.operations,
      experienceIdsFor,
    );
    const checksByExp = groupPlannedChecksByExperience(
      plan.checks,
      plannedOpById,
      experienceIdsFor,
    );

    for (const experienceId of new Set([
      ...opsByExp.keys(),
      ...checksByExp.keys(),
    ])) {
      const byRelease =
        byCell.get(experienceId) ?? new Map<string, PlannedCellScope[]>();
      const scopes = byRelease.get(plan.releaseId) ?? [];
      scopes.push({
        plannedExecution: plan,
        operations: opsByExp.get(experienceId) ?? [],
        checks: checksByExp.get(experienceId) ?? [],
      });
      byRelease.set(plan.releaseId, scopes);
      byCell.set(experienceId, byRelease);
    }
  }

  return byCell;
}

function groupPlannedOperationsByExperience(
  operations: readonly PlannedOperation[],
  experienceIdsFor: ExperienceLookup,
): Map<string, PlannedOperation[]> {
  const byExp = new Map<string, PlannedOperation[]>();
  for (const op of operations) {
    if (!op.inScope) continue;
    for (const experienceId of experienceIdsFor([op.subjectId])) {
      const list = byExp.get(experienceId) ?? [];
      list.push(op);
      byExp.set(experienceId, list);
    }
  }
  return byExp;
}

function groupPlannedChecksByExperience(
  checks: readonly PlannedCheck[],
  plannedOpById: ReadonlyMap<string, PlannedOperation>,
  experienceIdsFor: ExperienceLookup,
): Map<string, PlannedCheck[]> {
  const byExp = new Map<string, PlannedCheck[]>();
  for (const check of checks) {
    const relevantOpIds =
      check.checkKind === FOCUS_RESTORE_CHECK_KIND
        ? [check.targetOperationId, check.returningOperationId]
        : [check.checkpointOperationId];
    const subjectIds = relevantOpIds
      .map((id) => (id ? plannedOpById.get(id) : undefined))
      .filter((op): op is PlannedOperation => op !== undefined && op.inScope)
      .map((op) => op.subjectId);

    for (const experienceId of experienceIdsFor(subjectIds)) {
      const list = byExp.get(experienceId) ?? [];
      list.push(check);
      byExp.set(experienceId, list);
    }
  }
  return byExp;
}

function buildReleaseCells(
  experienceId: string,
  releaseIds: readonly string[],
  tallies: ReadonlyMap<string, ReadonlyMap<string, CellTally>>,
  coverage: PlannedCoverage,
): Record<string, ExperienceCell> {
  const releases: Record<string, ExperienceCell> = {};

  for (const releaseId of releaseIds) {
    const tally = tallies.get(experienceId)!.get(releaseId)!;
    const plannedScopes =
      coverage.plannedByCell.get(experienceId)?.get(releaseId) ?? [];

    if (!tally.hasUsableResult) {
      releases[releaseId] = {
        findingCount: null,
        findingSlugs: [],
        availability: "not-evaluated",
      };
      continue;
    }

    const findingSlugs = [...tally.findingSlugs].sort((a, b) =>
      a.localeCompare(b, "en"),
    );
    const isComplete =
      !tally.incomplete && isPlannedScopeComplete(plannedScopes, coverage);

    releases[releaseId] = {
      findingCount: findingSlugs.length,
      findingSlugs,
      availability: isComplete ? "evaluated" : "partial",
    };
  }

  return releases;
}

function isPlannedScopeComplete(
  plannedScopes: readonly PlannedCellScope[],
  coverage: PlannedCoverage,
): boolean {
  if (plannedScopes.length === 0) return false;

  let applicableChecks = 0;
  for (const scope of plannedScopes) {
    if (!scope.plannedExecution.expectationsKnown) return false;
    if (!coverage.executedPlanIds.has(scope.plannedExecution.id)) return false;

    for (const op of scope.operations) {
      if (!coverage.reachedOperationIds.has(op.id)) return false;
    }
    for (const check of scope.checks) {
      if (check.applicability === "not-applicable") continue;
      applicableChecks++;
      if (check.applicability === "unknown") return false;
      if (!coverage.verifiedCheckIds.has(check.id)) return false;
    }
  }

  return applicableChecks > 0;
}
