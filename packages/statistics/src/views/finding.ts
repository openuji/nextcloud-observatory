import {
  collectRoundCheckResults,
  indexExecutionOperations,
  uniqueMatchByPlanId,
  type PathRecord,
  type RoundCheckResult,
} from "../helpers/check-results.js";
import {
  FOCUS_RESTORE_CHECK_KIND,
  actualModality,
  createFindingAliasMap,
  expectedBehaviorFor,
  findingSlug,
  findingSubjectKey,
  findingTitle,
  focusFindingSubject,
  focusTransitions,
  registerFindingSlug,
} from "../helpers/finding-identity.js";
import { selectIssues } from "../helpers/issues.js";
import { selectEvaluationRounds } from "../helpers/rounds.js";
import {
  createExperienceLookup,
  createSubjectRegistry,
  sortExperiencesInAuthoredOrder,
  type SubjectRegistry,
} from "../helpers/subjects.js";
import type {
  ActualFindingResult,
  EvaluationRound,
  Execution,
  Experience,
  FindingDetail,
  FindingDetailsView,
  FindingIssueDetail,
  FindingResultItem,
  FindingSubject,
  MissingPlannedResult,
  ModelSubject,
  Operation,
  PlannedCheck,
  PlannedExecution,
  RawEvaluationData,
  ReportSelection,
  ReproductionPath,
} from "../types.js";

interface FindingResultGroup {
  readonly slug: string;
  readonly subject: FindingSubject;
  readonly results: RoundCheckResult[];
}

/**
 * Generate the slug-keyed map of individual finding details across selected history.
 * Keys match the exact slug set produced by generateFindings for the same input.
 */
export function generateFindingDetails(
  raw: RawEvaluationData,
  experiences: readonly Experience[],
  report: ReportSelection,
): FindingDetailsView {
  const { current, rounds, releaseIds, asOf, issueAsOf, productId } =
    selectEvaluationRounds(raw, report);
  const subjects = createSubjectRegistry(raw.subjects, raw.subjectAliases);
  const experienceIdsFor = createExperienceLookup(experiences, subjects);
  const aliasMap = createFindingAliasMap(raw.findingAliases);

  const checkResults = rounds.flatMap((round) =>
    collectRoundCheckResults(round, asOf, subjects, experienceIdsFor),
  );
  const findingsBySlug = groupFindingResultsBySlug(
    checkResults,
    productId,
    aliasMap,
  );
  const missingBySlug = collectMissingPlannedChecks(
    rounds,
    asOf,
    productId,
    findingsBySlug,
    subjects,
    aliasMap,
  );

  const details: FindingDetailsView = {};
  const sortedSlugs = [...findingsBySlug.keys()].sort((a, b) =>
    a.localeCompare(b, "en"),
  );

  for (const slug of sortedSlugs) {
    details[slug] = buildFindingDetail(
      findingsBySlug.get(slug)!,
      missingBySlug.get(slug) ?? [],
      {
        currentRoundId: current.id,
        releaseIds,
        experiences,
        subjectById: subjects.subjectById,
        issues: selectIssues(slug, raw.issues, raw.issueSnapshots, issueAsOf),
      },
    );
  }

  return details;
}

function groupFindingResultsBySlug(
  checkResults: readonly RoundCheckResult[],
  productId: string,
  aliasMap: ReadonlyMap<string, string>,
): Map<string, FindingResultGroup> {
  const slugToKey = new Map<string, string>();
  const allGroups = new Map<string, FindingResultGroup>();

  for (const item of checkResults) {
    if (!item.valid || !item.supported) continue;

    const subject = focusFindingSubject(productId, {
      checkKind: item.result.checkKind,
      invokingTransitionId: item.invokingTransitionId,
      returningTransitionId: item.returningTransitionId,
      invokingModalityId: item.invokingModalityId,
      returningModalityId: item.returningModalityId,
    });
    if (!subject) continue;

    const slug = findingSlug(subject, aliasMap);
    registerFindingSlug(slugToKey, slug, findingSubjectKey(subject));

    let group = allGroups.get(slug);
    if (!group) {
      group = { slug, subject, results: [] };
      allGroups.set(slug, group);
    }
    group.results.push(item);
  }

  // Keep only finding subjects that have at least one actual failure in selected history.
  const findings = new Map<string, FindingResultGroup>();
  for (const [slug, group] of allGroups) {
    if (group.results.some((item) => item.outcome === "failed")) {
      findings.set(slug, group);
    }
  }
  return findings;
}

function collectPlanMissingChecks(
  round: EvaluationRound,
  plan: PlannedExecution,
  executions: readonly Execution[],
  asOfMs: number,
  productId: string,
  findingsBySlug: ReadonlyMap<string, FindingResultGroup>,
  subjects: SubjectRegistry,
  aliasMap: ReadonlyMap<string, string>,
): { slug: string; missing: MissingPlannedResult }[] {
  const plannedOpById = new Map(plan.operations.map((op) => [op.id, op]));
  const inScopeChecks = plan.checks.filter((check) =>
    isInScopeFocusCheck(check, plannedOpById),
  );
  const collected: { slug: string; missing: MissingPlannedResult }[] = [];

  for (const check of inScopeChecks) {
    if (executions.length === 0) {
      const entry = buildMissingExecutionGap(
        round,
        plan,
        check,
        productId,
        findingsBySlug,
        subjects,
        aliasMap,
      );
      if (entry) collected.push(entry);
      continue;
    }

    for (const execution of executions) {
      const entry = buildMissingResultGap(
        round,
        plan,
        execution,
        check,
        asOfMs,
        productId,
        findingsBySlug,
        subjects,
        aliasMap,
      );
      if (entry) collected.push(entry);
    }
  }

  return collected;
}

function collectMissingPlannedChecks(
  rounds: readonly EvaluationRound[],
  asOf: string,
  productId: string,
  findingsBySlug: ReadonlyMap<string, FindingResultGroup>,
  subjects: SubjectRegistry,
  aliasMap: ReadonlyMap<string, string>,
): Map<string, MissingPlannedResult[]> {
  const asOfMs = Date.parse(asOf);
  const missingBySlug = new Map<string, MissingPlannedResult[]>();

  for (const round of rounds) {
    const executionsByPlanId = groupExecutionsByPlan(round.executions);
    for (const plan of round.plannedExecutions) {
      const entries = collectPlanMissingChecks(
        round,
        plan,
        executionsByPlanId.get(plan.id) ?? [],
        asOfMs,
        productId,
        findingsBySlug,
        subjects,
        aliasMap,
      );
      for (const { slug, missing } of entries) {
        const list = missingBySlug.get(slug) ?? [];
        list.push(missing);
        missingBySlug.set(slug, list);
      }
    }
  }

  return missingBySlug;
}

function groupExecutionsByPlan(
  executions: readonly Execution[],
): Map<string, Execution[]> {
  const byPlan = new Map<string, Execution[]>();
  for (const execution of executions) {
    const list = byPlan.get(execution.plannedExecutionId) ?? [];
    list.push(execution);
    byPlan.set(execution.plannedExecutionId, list);
  }
  return byPlan;
}

function isInScopeFocusCheck(
  check: PlannedCheck,
  plannedOpById: ReadonlyMap<string, PlannedExecution["operations"][number]>,
): boolean {
  if (check.checkKind !== FOCUS_RESTORE_CHECK_KIND) return false;
  const opIds = [
    check.checkpointOperationId,
    check.targetOperationId,
    check.returningOperationId,
  ].filter((id): id is string => id !== undefined);
  return opIds.some((id) => plannedOpById.get(id)?.inScope === true);
}

function buildMissingExecutionGap(
  round: EvaluationRound,
  plan: PlannedExecution,
  check: PlannedCheck,
  productId: string,
  findingsBySlug: ReadonlyMap<string, FindingResultGroup>,
  subjects: SubjectRegistry,
  aliasMap: ReadonlyMap<string, string>,
): { slug: string; missing: MissingPlannedResult } | undefined {
  const { invokingTransitionId, returningTransitionId } = focusTransitions(
    check,
    undefined,
    subjects.resolveSubjectId,
  );
  // Planned execution never ran: use intended modalities strictly to associate the gap.
  const plannedSubject = focusFindingSubject(productId, {
    checkKind: check.checkKind,
    invokingTransitionId,
    returningTransitionId,
    invokingModalityId: check.intendedInvokingModalityId,
    returningModalityId: check.intendedReturningModalityId,
  });
  if (!plannedSubject) return undefined;

  const slug = findingSlug(plannedSubject, aliasMap);
  if (!findingsBySlug.has(slug)) return undefined;

  return {
    slug,
    missing: {
      kind: "missing-planned",
      evaluationRoundId: round.id,
      evaluationRoundFinishedAt: round.finishedAt!,
      releaseId: plan.releaseId,
      plannedExecutionId: plan.id,
      executionId: null,
      checkId: check.id,
      outcome:
        check.applicability === "not-applicable"
          ? "not-applicable"
          : "not-executed",
      applicability: check.applicability,
      reason: "missing-execution",
      pathIds: [],
      operationIds: [],
    },
  };
}

function missingOutcomeFor(
  check: PlannedCheck,
  checkpointOp: Operation | undefined,
): MissingPlannedResult["outcome"] {
  if (check.applicability === "not-applicable") return "not-applicable";
  const reached =
    checkpointOp !== undefined &&
    (checkpointOp.outcome === "passed" || checkpointOp.outcome === "failed");
  return reached ? "missing-result" : "not-executed";
}

function buildMissingResultGap(
  round: EvaluationRound,
  plan: PlannedExecution,
  execution: Execution,
  check: PlannedCheck,
  asOfMs: number,
  productId: string,
  findingsBySlug: ReadonlyMap<string, FindingResultGroup>,
  subjects: SubjectRegistry,
  aliasMap: ReadonlyMap<string, string>,
): { slug: string; missing: MissingPlannedResult } | undefined {
  const hasActualResult = execution.checkResults.some(
    (result) =>
      result.checkId === check.id &&
      (!result.observedAt || Date.parse(result.observedAt) <= asOfMs),
  );
  if (hasActualResult) return undefined;

  const execOps = indexExecutionOperations(round.id, execution);
  const checkpointOp = uniqueMatchByPlanId(
    execOps.operations,
    check.checkpointOperationId,
  );
  const invokingOp = uniqueMatchByPlanId(
    execOps.operations,
    check.targetOperationId,
  );
  const returningOp = uniqueMatchByPlanId(
    execOps.operations,
    check.returningOperationId,
  );

  const { invokingTransitionId, returningTransitionId } = focusTransitions(
    check,
    undefined,
    subjects.resolveSubjectId,
  );
  const plannedSubject = focusFindingSubject(productId, {
    checkKind: check.checkKind,
    invokingTransitionId,
    returningTransitionId,
    invokingModalityId:
      actualModality(invokingOp) ?? check.intendedInvokingModalityId,
    returningModalityId:
      actualModality(returningOp) ?? check.intendedReturningModalityId,
  });
  if (!plannedSubject) return undefined;

  const slug = findingSlug(plannedSubject, aliasMap);
  if (!findingsBySlug.has(slug)) return undefined;

  const outcome = missingOutcomeFor(check, checkpointOp);
  const operationIds = [
    ...new Set(
      [checkpointOp, invokingOp, returningOp]
        .filter((op): op is Operation => op !== undefined)
        .map((op) => op.id),
    ),
  ].sort((a, b) => a.localeCompare(b, "en"));
  const pathIds = [
    ...new Set(operationIds.map((opId) => execOps.pathIdByOp.get(opId)!)),
  ].sort((a, b) => a.localeCompare(b, "en"));

  return {
    slug,
    missing: {
      kind: "missing-planned",
      evaluationRoundId: round.id,
      evaluationRoundFinishedAt: round.finishedAt!,
      releaseId: plan.releaseId,
      plannedExecutionId: plan.id,
      executionId: execution.id,
      checkId: check.id,
      outcome,
      applicability: check.applicability,
      reason:
        check.applicability === "unknown" ? "unknown-applicability" : outcome,
      pathIds,
      operationIds,
    },
  };
}

function buildFindingDetail(
  group: FindingResultGroup,
  missing: readonly MissingPlannedResult[],
  context: {
    currentRoundId: string;
    releaseIds: readonly string[];
    experiences: readonly Experience[];
    subjectById: ReadonlyMap<string, ModelSubject>;
    issues: FindingIssueDetail[];
  },
): FindingDetail {
  const failures = group.results
    .filter((item) => item.outcome === "failed")
    .sort(byRoundThenResultId);
  const currentFailures = failures.filter(
    (item) => item.evaluationRoundId === context.currentRoundId,
  );

  const affectedReleaseSet = new Set(
    currentFailures.map((item) => item.releaseId),
  );
  const affectedReleases = context.releaseIds.filter((releaseId) =>
    affectedReleaseSet.has(releaseId),
  );
  const experienceIds = sortExperiencesInAuthoredOrder(
    currentFailures.flatMap((item) => item.experienceIds),
    context.experiences,
  );

  const results: FindingResultItem[] = [
    ...group.results.map(toActualFindingResult),
    ...missing,
  ].sort(byResultTimeline);

  const firstFailure = failures[0]!;
  return {
    slug: group.slug,
    title: findingTitle(
      group.subject,
      firstFailure.result.checkLabel ?? firstFailure.check.label,
      context.subjectById,
    ),
    checkKind: group.subject.checkKind,
    subject: group.subject,
    expectedBehavior: expectedBehaviorFor(
      group.subject.checkKind,
      firstFailure.result.expectedBehavior,
    ),
    affectedReleases,
    experienceIds,
    results,
    reproductionPaths: buildReproductionPaths(failures, context.currentRoundId),
    issues: context.issues,
  };
}

function toActualFindingResult(item: RoundCheckResult): ActualFindingResult {
  return {
    kind: "actual",
    id: item.result.id,
    evaluationRoundId: item.evaluationRoundId,
    evaluationRoundFinishedAt: item.evaluationRoundFinishedAt,
    releaseId: item.releaseId,
    plannedExecutionId: item.plannedExecutionId,
    executionId: item.executionId,
    checkId: item.check.id,
    outcome: item.outcome!,
    ...(item.result.observedAt ? { observedAt: item.result.observedAt } : {}),
    ...(item.result.reason ? { reason: item.result.reason } : {}),
    pathIds: [...item.pathIds],
    operationIds: [...item.operationIds],
    ...(item.invokingModalityId
      ? { invokingModalityId: item.invokingModalityId }
      : {}),
    ...(item.returningModalityId
      ? { returningModalityId: item.returningModalityId }
      : {}),
    materialisationRefs: [...item.materialisationRefs],
    evidence: item.result.evidence.map((entry) => ({ ...entry })),
  };
}

function buildReproductionPaths(
  failures: readonly RoundCheckResult[],
  currentRoundId: string,
): ReproductionPath[] {
  const pathById = new Map<string, PathRecord>();
  const resultIdsByPath = new Map<string, Set<string>>();

  for (const failure of failures) {
    for (const record of failure.paths) {
      pathById.set(record.path.id, record);
      const ids = resultIdsByPath.get(record.path.id) ?? new Set<string>();
      ids.add(failure.result.id);
      resultIdsByPath.set(record.path.id, ids);
    }
  }

  return [...resultIdsByPath.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([pathId, resultIds]) => {
      const record = pathById.get(pathId)!;
      return {
        pathId,
        evaluationRoundId: record.evaluationRoundId,
        releaseId: record.releaseId,
        executionId: record.executionId,
        segmentId: record.segment.id,
        journeyId: record.segment.journeyId,
        proposal: record.path.proposal,
        source: record.path.source,
        resolver: record.segment.resolver,
        ...(record.segment.selection
          ? { selection: record.segment.selection }
          : {}),
        current: record.evaluationRoundId === currentRoundId,
        resultIds: [...resultIds].sort((a, b) => a.localeCompare(b, "en")),
        operations: record.path.operations.map((op) => ({
          ...op,
          attempts: op.attempts.map((attempt) => ({ ...attempt })),
          evidence: op.evidence.map((entry) => ({ ...entry })),
        })),
      };
    });
}

function byRoundThenResultId(a: RoundCheckResult, b: RoundCheckResult): number {
  return (
    Date.parse(a.evaluationRoundFinishedAt) -
      Date.parse(b.evaluationRoundFinishedAt) ||
    a.result.id.localeCompare(b.result.id, "en")
  );
}

function byResultTimeline(a: FindingResultItem, b: FindingResultItem): number {
  return (
    Date.parse(a.evaluationRoundFinishedAt) -
      Date.parse(b.evaluationRoundFinishedAt) ||
    a.releaseId.localeCompare(b.releaseId, "en") ||
    a.kind.localeCompare(b.kind, "en") ||
    a.checkId.localeCompare(b.checkId, "en") ||
    (a.executionId ?? "").localeCompare(b.executionId ?? "", "en")
  );
}
