import { unique } from "./canonical.js";
import {
  focusFindingSubject,
  axeFindingSubject,
  findingSubjectKey,
} from "./correlation.js";
import {
  actualCheckOperations,
  actualModalities,
  isAuditScopeComplete,
} from "./normalize.js";
import type {
  AttributionRules,
  ObservationProvenance,
  ResolvedObservation,
} from "./observations.js";
import type {
  ExecutionContext,
  PlannedExecutionContext,
  PlannedExecutionScope,
} from "./execution-view.js";
import type { Check, PlannedAuditScope } from "./schema.js";
import type {
  Diagnostic,
  ObservationRecord,
  OperationContext,
  Outcome,
  VerificationRef,
} from "./types.js";
export interface VerificationEntry {
  readonly findingSubjectKey?: string;
  readonly evaluationRoundId: string;
  readonly releaseId: string;
  readonly outcome: Outcome;
  readonly ref: VerificationRef;
}
interface PlannedVerification {
  verifications: VerificationEntry[];
  diagnostics: Diagnostic[];
}
interface PlannedVerificationLookups extends ObservationProvenance {
  readonly operationsByExecutionPlan: ReadonlyMap<
    string,
    ReadonlyMap<string, readonly OperationContext[]>
  >;
}
export function actualVerifications(
  observations: readonly ResolvedObservation[],
  checks: ReadonlyMap<string, Check>,
): VerificationEntry[] {
  return observations.map(({ record, findingSubjectKey }) => ({
    findingSubjectKey,
    evaluationRoundId: record.evaluationRoundId,
    releaseId: record.releaseId,
    outcome: record.outcome,
    ref: {
      id: record.id,
      observationId: record.id,
      ...(record.type === "check-result" ? { checkId: record.checkId } : {}),
      plannedExecutionId: record.plannedExecutionId,
      executionId: record.executionId,
      pathIds: record.pathIds,
      operationIds: record.operationIds,
      applicability:
        record.type === "check-result"
          ? (checks.get(record.checkId)?.applicability ?? "applicable")
          : "applicable",
      ...(record.reason ? { reason: record.reason } : {}),
    },
  }));
}
function plannedKey(
  productId: string,
  check: Readonly<Check>,
  modalities: {
    invokingModalityId?: string;
    returningModalityId?: string;
  } = {},
) {
  const subject = focusFindingSubject(productId, {
    ...check,
    invokingModalityId:
      modalities.invokingModalityId ?? check.intendedInvokingModalityId,
    returningModalityId:
      modalities.returningModalityId ?? check.intendedReturningModalityId,
  });
  return subject ? findingSubjectKey(subject) : undefined;
}
function derivePlannedVerification(
  { round, execution, plannedExecution }: ExecutionContext,
  check: Readonly<Check>,
  observations: readonly ObservationRecord[],
  lookups: PlannedVerificationLookups,
  { experienceIds }: AttributionRules,
  productId: string,
): PlannedVerification {
  if (observations.length) return { verifications: [], diagnostics: [] };
  const operationIds = new Set([
    check.checkpointOperationId,
    check.targetOperationId,
    check.returningOperationId,
  ]);
  const plannedOperations = plannedExecution.operations.filter((operation) =>
    operationIds.has(operation.id),
  );
  if (!plannedOperations.some((operation) => operation.inScope))
    return { verifications: [], diagnostics: [] };
  const actual = actualCheckOperations(
    check,
    lookups.operationsByExecutionPlan.get(execution.id),
  );
  const reached =
    actual.checkpoint &&
    ["passed", "failed"].includes(actual.checkpoint.operation.outcome);
  const outcome: Outcome =
    check.applicability === "not-applicable"
      ? "not-applicable"
      : reached
        ? "missing-result"
        : "not-executed";
  const related = [actual.checkpoint, actual.invoking, actual.returning].filter(
    (context) => !!context,
  );
  const ref: VerificationRef = {
    id: `${check.id}/execution/${encodeURIComponent(execution.id)}`,
    checkId: check.id,
    plannedExecutionId: plannedExecution.id,
    executionId: execution.id,
    pathIds: unique(related.map((context) => context.path.id)),
    operationIds: unique(related.map((context) => context.operation.id)),
    applicability: check.applicability,
    plannedCheck: check,
    plannedOperations: plannedExecution.operations,
    reason:
      check.applicability === "unknown" ? "unknown-applicability" : outcome,
  };
  return {
    verifications: [
      {
        findingSubjectKey: plannedKey(
          productId,
          check,
          actualModalities(actual, lookups.operations),
        ),
        evaluationRoundId: round.id,
        releaseId: plannedExecution.releaseId,
        outcome,
        ref,
      },
    ],
    diagnostics: [
      {
        code: outcome,
        message: "Planned check has no usable actual result",
        evaluationRoundId: round.id,
        releaseId: plannedExecution.releaseId,
        plannedExecutionId: plannedExecution.id,
        experienceIds: experienceIds(
          plannedOperations
            .filter((op) => op.inScope)
            .map((op) => op.subjectId),
        ),
        record: {
          ...ref,
          paths: ref.pathIds.map((id) => lookups.paths.get(id)),
        },
      },
    ],
  };
}
function missingExecutionVerification(
  { round, plannedExecution }: PlannedExecutionContext,
  { experienceIds }: AttributionRules,
  productId: string,
): PlannedVerification {
  return {
    verifications: plannedExecution.checks.map((check) => ({
      findingSubjectKey: plannedKey(productId, check),
      evaluationRoundId: round.id,
      releaseId: plannedExecution.releaseId,
      outcome:
        check.applicability === "not-applicable"
          ? "not-applicable"
          : "not-executed",
      ref: {
        id: `${check.id}/missing-execution`,
        checkId: check.id,
        plannedExecutionId: plannedExecution.id,
        executionId: null,
        operationIds: [],
        pathIds: [],
        applicability: check.applicability,
        reason: "missing-execution",
        plannedCheck: check,
        plannedOperations: plannedExecution.operations,
      },
    })),
    diagnostics: [
      {
        code: "missing-execution",
        message: "Planned execution has no execution record",
        evaluationRoundId: round.id,
        releaseId: plannedExecution.releaseId,
        plannedExecutionId: plannedExecution.id,
        experienceIds: experienceIds(
          plannedExecution.operations
            .filter((op) => op.inScope)
            .map((op) => op.subjectId),
        ),
        record: {
          plannedChecks: plannedExecution.checks,
          plannedAuditScopes: plannedExecution.auditScopes,
          plannedOperations: plannedExecution.operations,
        },
      },
    ],
  };
}
function auditScopeGaps(
  context: PlannedExecutionContext,
  execution: ExecutionContext["execution"] | undefined,
  lookups: PlannedVerificationLookups,
  { experienceIds }: AttributionRules,
  productId: string,
): PlannedVerification {
  const { round, plannedExecution } = context;
  const results = plannedExecution.auditScopes.flatMap((scope) => {
    if (execution && isAuditScopeComplete(scope, execution.auditCaptures))
      return [];
    const actualByPlan = execution
      ? lookups.operationsByExecutionPlan.get(execution.id)
      : undefined;
    const related = scope.operationIds.flatMap(
      (id) => actualByPlan?.get(id) ?? [],
    );
    const reached = related.some((context) =>
      ["passed", "failed"].includes(context.operation.outcome),
    );
    const outcome: Outcome =
      scope.applicability === "not-applicable"
        ? "not-applicable"
        : reached
          ? "missing-result"
          : "not-executed";
    const refs = {
      evaluationRoundId: round.id,
      releaseId: plannedExecution.releaseId,
      plannedExecutionId: plannedExecution.id,
    };
    // These optional target/rule expectations are fixture-only supplements, not PlanChecks.
    const verifications = scope.syntheticTargetRuleId
      ? scope.controlIds.map((controlId) => {
          const subject = axeFindingSubject(productId, {
            observerKind: "axe",
            ruleId: scope.syntheticTargetRuleId!,
            controlId,
          });
          return {
            ...refs,
            findingSubjectKey: subject ? findingSubjectKey(subject) : undefined,
            outcome,
            ref: {
              id: `${scope.id}/${encodeURIComponent(controlId)}/${execution?.id ?? "missing-execution"}`,
              auditScopeId: scope.id,
              plannedExecutionId: plannedExecution.id,
              executionId: execution?.id ?? null,
              operationIds: unique(related.map((c) => c.operation.id)),
              pathIds: unique(related.map((c) => c.path.id)),
              applicability: scope.applicability,
              plannedAuditScope: scope,
              plannedOperations: plannedExecution.operations,
              reason: execution ? outcome : "missing-execution",
            },
          };
        })
      : [];
    return [
      {
        verifications,
        diagnostics: [
          {
            code: execution ? outcome : "missing-execution",
            message: "Planned audit scope has no completed capture",
            ...refs,
            experienceIds: experienceIds([
              ...plannedExecution.operations
                .filter(
                  (op) => scope.operationIds.includes(op.id) && op.inScope,
                )
                .map((op) => op.subjectId),
              ...scope.controlIds,
            ]),
            record: {
              plannedAuditScope: scope,
              auditCaptures:
                execution?.auditCaptures.filter(
                  (capture) => capture.scopeId === scope.id,
                ) ?? [],
            },
          },
        ],
      },
    ];
  });
  return {
    verifications: results.flatMap((r) => r.verifications),
    diagnostics: results.flatMap((r) => r.diagnostics),
  };
}

/** Planned gaps never manufacture an observation or target-level axe pass. */
export function plannedVerificationGaps(
  { plans, executions }: PlannedExecutionScope,
  observations: readonly ResolvedObservation[],
  lookups: PlannedVerificationLookups,
  attribution: AttributionRules,
  productId: string,
) {
  const byExecution = Map.groupBy(
    observations,
    ({ record }) => record.executionId,
  );
  const actualPlans = executions.flatMap((context) => {
    const byCheck = Map.groupBy(
      (byExecution.get(context.execution.id) ?? [])
        .map(({ record }) => record)
        .filter((record) => record.type === "check-result"),
      (record) => record.checkId,
    );
    return context.plannedExecution.checks.map((check) =>
      derivePlannedVerification(
        context,
        check,
        byCheck.get(check.id) ?? [],
        lookups,
        attribution,
        productId,
      ),
    );
  });
  const executed = new Set(
    executions.map(({ plannedExecution }) => plannedExecution.id),
  );
  const missing = plans
    .filter(({ plannedExecution }) => !executed.has(plannedExecution.id))
    .map((plan) => missingExecutionVerification(plan, attribution, productId));
  const auditGaps = plans
    .map((plan) => {
      const actual = executions.filter(
        (context) => context.plannedExecution.id === plan.plannedExecution.id,
      );
      return actual.length
        ? actual.map((context) =>
            auditScopeGaps(
              plan,
              context.execution,
              lookups,
              attribution,
              productId,
            ),
          )
        : [auditScopeGaps(plan, undefined, lookups, attribution, productId)];
    })
    .flat();
  const planned = [...actualPlans, ...missing, ...auditGaps];
  return {
    gaps: planned.flatMap((p) => p.verifications),
    diagnostics: planned.flatMap((p) => p.diagnostics),
  };
}
