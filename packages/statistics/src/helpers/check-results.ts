import {
  FOCUS_RESTORE_CHECK_KIND,
  actualModality,
  canonicalJson,
  focusTransitions,
  isActualOutcome,
} from "./finding-identity.js";
import type { ExperienceLookup, SubjectRegistry } from "./subjects.js";
import type {
  ActualCheckOutcome,
  CheckResult,
  EvaluationRound,
  Execution,
  Operation,
  Path,
  PlannedCheck,
  PlannedExecution,
  Segment,
} from "../types.js";

export interface PathRecord {
  readonly evaluationRoundId: string;
  readonly releaseId: string;
  readonly executionId: string;
  readonly segment: Segment;
  readonly path: Path;
}

export interface ExecutionOperations {
  readonly operations: readonly Operation[];
  readonly operationById: ReadonlyMap<string, Operation>;
  readonly pathIdByOp: ReadonlyMap<string, string>;
  readonly pathById: ReadonlyMap<string, PathRecord>;
}

/** Validated, in-scope check result with its resolved execution and focus context. */
export interface RoundCheckResult {
  readonly evaluationRoundId: string;
  readonly evaluationRoundFinishedAt: string;
  readonly releaseId: string;
  readonly plannedExecutionId: string;
  readonly executionId: string;
  readonly check: PlannedCheck;
  readonly result: CheckResult;
  readonly valid: boolean;
  readonly supported: boolean;
  readonly outcome?: ActualCheckOutcome;
  readonly possibleExperienceIds: readonly string[];
  readonly experienceIds: readonly string[];
  readonly invokingTransitionId?: string;
  readonly returningTransitionId?: string;
  readonly invokingModalityId?: string;
  readonly returningModalityId?: string;
  readonly hasReturningOperation: boolean;
  readonly operationIds: readonly string[];
  readonly pathIds: readonly string[];
  readonly paths: readonly PathRecord[];
  readonly materialisationRefs: readonly string[];
}

export function indexPlans(
  round: EvaluationRound,
): ReadonlyMap<string, PlannedExecution> {
  const byId = new Map<string, PlannedExecution>();
  for (const plan of round.plannedExecutions) {
    if (byId.has(plan.id)) {
      throw new Error(`Duplicate planned execution ID: ${plan.id}`);
    }
    byId.set(plan.id, plan);
  }
  return byId;
}

export function indexExecutionOperations(
  roundId: string,
  execution: Execution,
): ExecutionOperations {
  const operations: Operation[] = [];
  const operationById = new Map<string, Operation>();
  const pathIdByOp = new Map<string, string>();
  const pathById = new Map<string, PathRecord>();

  const pathEntries = execution.segments.flatMap((segment) =>
    segment.paths.map((path) => ({ segment, path })),
  );

  for (const { segment, path } of pathEntries) {
    pathById.set(path.id, {
      evaluationRoundId: roundId,
      releaseId: execution.releaseId,
      executionId: execution.id,
      segment,
      path,
    });
    for (const operation of path.operations) {
      if (operationById.has(operation.id)) {
        throw new Error(`Duplicate operation ID: ${operation.id}`);
      }
      operations.push(operation);
      operationById.set(operation.id, operation);
      pathIdByOp.set(operation.id, path.id);
    }
  }

  return { operations, operationById, pathIdByOp, pathById };
}

export function uniqueMatchByPlanId(
  operations: readonly Operation[],
  planId: string | undefined,
): Operation | undefined {
  if (!planId) return undefined;
  const matches = operations.filter((op) => (op.planId ?? op.id) === planId);
  return matches.length === 1 ? matches[0] : undefined;
}

/** Enforce one check result per (checkId, executionId); reject conflicting duplicates. */
function deduplicateExecutionResults(
  checkResults: readonly CheckResult[],
  executionId: string,
): CheckResult[] {
  const byCheckId = new Map<string, CheckResult>();
  const sorted = [...checkResults].sort((a, b) => a.id.localeCompare(b.id, "en"));

  for (const result of sorted) {
    const previous = byCheckId.get(result.checkId);
    if (previous) {
      const samePayload =
        canonicalJson({ ...previous, id: undefined }) ===
        canonicalJson({ ...result, id: undefined });
      if (!samePayload) {
        throw new Error(
          `Conflicting check result for check "${result.checkId}" in execution "${executionId}"`,
        );
      }
      continue;
    }
    byCheckId.set(result.checkId, result);
  }

  return [...byCheckId.values()];
}

function resolveReferencedOperations(
  result: CheckResult,
  operationById: ReadonlyMap<string, Operation>,
): { operationIds: string[]; operations: Operation[] } {
  const operationIds = [
    ...new Set(
      [
        ...result.operationIds,
        result.checkpointOperationId,
        result.targetOperationId,
        result.invokingOperationId,
        result.returningOperationId,
      ].filter((id): id is string => id !== undefined),
    ),
  ].sort((a, b) => a.localeCompare(b, "en"));

  const operations = operationIds.map((id) => {
    const op = operationById.get(id);
    if (!op) {
      throw new Error(
        `Check result "${result.id}" references unknown operation "${id}"`,
      );
    }
    return op;
  });

  return { operationIds, operations };
}

function validateFocusOccurrence(
  result: CheckResult,
  operation: Operation | undefined,
  transitionId: string | undefined,
  checkpoint: Operation,
  pathIdByOp: ReadonlyMap<string, string>,
  resolveSubjectId: (id: string) => string,
): void {
  if (!operation) return;
  if (
    operation.kind !== "transition" ||
    (transitionId && resolveSubjectId(operation.subjectId) !== transitionId)
  ) {
    throw new Error(
      `Focus transition conflicts with operation topology on check result: ${result.id}`,
    );
  }
  if (pathIdByOp.get(operation.id) !== pathIdByOp.get(checkpoint.id)) {
    throw new Error(`Check result crosses path boundary: ${result.id}`);
  }
  for (const boundary of ["sessionInstance", "proposalIndex"] as const) {
    const checkpointBoundary = checkpoint.source?.references?.[boundary];
    const operationBoundary = operation.source?.references?.[boundary];
    if (
      checkpointBoundary !== undefined &&
      operationBoundary !== undefined &&
      operationBoundary !== checkpointBoundary
    ) {
      throw new Error(
        `Check result crosses ${boundary} boundary: ${result.id}`,
      );
    }
  }
}

function collectMaterialisationRefs(operations: readonly Operation[]): string[] {
  const refs = new Set<string>();
  for (const operation of operations) {
    if (operation.materialisationId) refs.add(operation.materialisationId);
    for (const attempt of operation.attempts) {
      if (attempt.materialisationId) refs.add(attempt.materialisationId);
    }
  }
  return [...refs].sort((a, b) => a.localeCompare(b, "en"));
}

function validateExecutionScope(
  execution: Execution,
  plansById: ReadonlyMap<string, PlannedExecution>,
): PlannedExecution {
  const plan = plansById.get(execution.plannedExecutionId);
  if (!plan) {
    throw new Error(
      `Execution "${execution.id}" references unknown planned execution "${execution.plannedExecutionId}"`,
    );
  }
  if (
    plan.releaseId !== execution.releaseId ||
    plan.testId !== execution.testId
  ) {
    throw new Error(
      `Execution "${execution.id}" conflicts with planned execution scope`,
    );
  }
  return plan;
}

function validateCheckAuthorization(
  result: CheckResult,
  check: PlannedCheck,
  execution: Execution,
): void {
  if (
    execution.checkObservers &&
    execution.checkObservers[check.id] !== result.observerId
  ) {
    throw new Error(`Unauthorized check observer on result: ${result.id}`);
  }
  if (
    result.rawResult &&
    (result.rawResult.status === "passed"
      ? result.outcome !== "passed"
      : result.outcome !== "failed" && result.outcome !== "unverifiable")
  ) {
    throw new Error(
      `Check result outcome conflicts with rawResult: ${result.id}`,
    );
  }
}

function evaluateFocusDetails(
  result: CheckResult,
  check: PlannedCheck,
  checkpoint: Operation,
  execOps: ExecutionOperations,
  subjects: SubjectRegistry,
  experienceIdsFor: ExperienceLookup,
) {
  const { invokingTransitionId, returningTransitionId } = focusTransitions(
    check,
    result,
    subjects.resolveSubjectId,
  );
  const invokingOp = result.invokingOperationId
    ? execOps.operationById.get(result.invokingOperationId)
    : uniqueMatchByPlanId(execOps.operations, check.targetOperationId);
  const returningOp = result.returningOperationId
    ? execOps.operationById.get(result.returningOperationId)
    : uniqueMatchByPlanId(execOps.operations, check.returningOperationId);

  validateFocusOccurrence(
    result,
    invokingOp,
    invokingTransitionId,
    checkpoint,
    execOps.pathIdByOp,
    subjects.resolveSubjectId,
  );
  validateFocusOccurrence(
    result,
    returningOp,
    returningTransitionId,
    checkpoint,
    execOps.pathIdByOp,
    subjects.resolveSubjectId,
  );

  // Attribute strictly via relevant invoking/returning in-scope operations.
  const relevantSubjectIds = [invokingOp, returningOp]
    .filter((op): op is Operation => op !== undefined && op.inScope)
    .map((op) => op.subjectId);

  return {
    experienceIds: experienceIdsFor(relevantSubjectIds),
    invokingTransitionId,
    returningTransitionId,
    invokingModalityId: actualModality(invokingOp, result.invokingAttemptId),
    returningModalityId: actualModality(returningOp, result.returningAttemptId),
    hasReturningOperation: returningOp !== undefined,
  };
}

function evaluateCheckResult(
  round: EvaluationRound,
  plan: PlannedExecution,
  execution: Execution,
  execOps: ExecutionOperations,
  checksById: ReadonlyMap<string, PlannedCheck>,
  result: CheckResult,
  asOfMs: number,
  subjects: SubjectRegistry,
  experienceIdsFor: ExperienceLookup,
): RoundCheckResult | undefined {
  if (result.observedAt && Date.parse(result.observedAt) > asOfMs) {
    return undefined;
  }

  const check = checksById.get(result.checkId);
  if (!check || check.checkKind !== result.checkKind) {
    throw new Error(
      `Check result "${result.id}" references unknown or mismatched check "${result.checkId}"`,
    );
  }
  validateCheckAuthorization(result, check, execution);

  const { operationIds, operations } = resolveReferencedOperations(
    result,
    execOps.operationById,
  );
  const inScopeOps = operations.filter((op) => op.inScope);
  if (inScopeOps.length === 0) return undefined;

  const checkpoint = execOps.operationById.get(result.checkpointOperationId)!;
  const pathIds = [
    ...new Set(operationIds.map((opId) => execOps.pathIdByOp.get(opId)!)),
  ].sort((a, b) => a.localeCompare(b, "en"));

  const base = {
    evaluationRoundId: round.id,
    evaluationRoundFinishedAt: round.finishedAt!,
    releaseId: execution.releaseId,
    plannedExecutionId: plan.id,
    executionId: execution.id,
    check,
    result,
    possibleExperienceIds: experienceIdsFor(inScopeOps.map((op) => op.subjectId)),
    operationIds,
    pathIds,
    paths: pathIds.map((id) => execOps.pathById.get(id)!),
    materialisationRefs: collectMaterialisationRefs(operations),
  };

  if (!isActualOutcome(result.outcome) || checkpoint.outcome === "not-executed") {
    return {
      ...base,
      valid: false,
      supported: result.checkKind === FOCUS_RESTORE_CHECK_KIND,
      experienceIds: [],
      hasReturningOperation: false,
    };
  }

  if (result.checkKind !== FOCUS_RESTORE_CHECK_KIND) {
    return {
      ...base,
      valid: true,
      supported: false,
      outcome: result.outcome,
      experienceIds: [],
      hasReturningOperation: false,
    };
  }

  return {
    ...base,
    valid: true,
    supported: true,
    outcome: result.outcome,
    ...evaluateFocusDetails(
      result,
      check,
      checkpoint,
      execOps,
      subjects,
      experienceIdsFor,
    ),
  };
}

/**
 * Extract validated, in-scope check results from one evaluation round at or before asOf.
 * Stateless helper shared across views; does not group findings or compute view projections.
 */
export function collectRoundCheckResults(
  round: EvaluationRound,
  asOf: string,
  subjects: SubjectRegistry,
  experienceIdsFor: ExperienceLookup,
): RoundCheckResult[] {
  const asOfMs = Date.parse(asOf);
  const plansById = indexPlans(round);
  const collected: RoundCheckResult[] = [];

  for (const execution of round.executions) {
    const plan = validateExecutionScope(execution, plansById);
    const execOps = indexExecutionOperations(round.id, execution);
    const checksById = new Map(plan.checks.map((check) => [check.id, check]));
    const checkResults = deduplicateExecutionResults(
      execution.checkResults,
      execution.id,
    );

    for (const result of checkResults) {
      const evaluated = evaluateCheckResult(
        round,
        plan,
        execution,
        execOps,
        checksById,
        result,
        asOfMs,
        subjects,
        experienceIdsFor,
      );
      if (evaluated) collected.push(evaluated);
    }
  }

  return collected;
}
