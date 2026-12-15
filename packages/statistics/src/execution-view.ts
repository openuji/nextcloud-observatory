import type { Check, EvaluationRound } from "./schema.js";
import type { SelectedEvaluation } from "./selection.js";
import type { OperationContext, Trace } from "./types.js";

export type PlannedExecutionContext = Readonly<
  Pick<OperationContext, "round" | "plannedExecution">
>;
export type ExecutionContext = PlannedExecutionContext &
  Readonly<Pick<OperationContext, "execution">>;
export interface PlannedExecutionScope {
  readonly plans: readonly PlannedExecutionContext[];
  readonly executions: readonly ExecutionContext[];
}
export interface CurrentRoundFacts {
  readonly evaluationRoundId: string;
  readonly plannedExecutions: Readonly<EvaluationRound["plannedExecutions"]>;
  readonly executions: Readonly<EvaluationRound["executions"]>;
  readonly operations: readonly OperationContext[];
}

/** Index only the selected history; consumers receive the relations they use. */
export function buildExecutionView(
  selection: Pick<SelectedEvaluation, "evaluationRounds" | "current">,
) {
  const plans: PlannedExecutionContext[] = selection.evaluationRounds.flatMap(
    (round) =>
      round.plannedExecutions.map((plannedExecution) => ({
        round,
        plannedExecution,
      })),
  );
  const plannedExecutions = new Map(
    plans.map(({ plannedExecution }) => [
      plannedExecution.id,
      plannedExecution,
    ]),
  );
  const executions: ExecutionContext[] = selection.evaluationRounds.flatMap(
    (round) =>
      round.executions.map((execution) => ({
        round,
        execution,
        plannedExecution: plannedExecutions.get(execution.plannedExecutionId)!,
      })),
  );
  const paths = new Map<string, Trace>();
  const contexts: OperationContext[] = [];
  for (const context of executions)
    for (const segment of context.execution.segments)
      for (const path of segment.paths) {
        paths.set(path.id, {
          id: path.id,
          executionId: context.execution.id,
          segmentId: segment.id,
          journeyId: segment.journeyId,
          proposal: path.proposal,
          source: path.source,
          resolver: segment.resolver,
          ...(segment.selection ? { selection: segment.selection } : {}),
          operations: path.operations,
        });
        for (const operation of path.operations)
          contexts.push({ ...context, segment, path, operation });
      }
  const operations: ReadonlyMap<string, OperationContext> = new Map(
    contexts.map((context) => [context.operation.id, context]),
  );
  const checks: ReadonlyMap<string, Check> = new Map(
    plans.flatMap(({ plannedExecution }) =>
      plannedExecution.checks.map((check) => [check.id, check] as const),
    ),
  );
  const operationsByExecutionPlan: ReadonlyMap<
    string,
    ReadonlyMap<string, readonly OperationContext[]>
  > = new Map(
    [...Map.groupBy(contexts, (context) => context.execution.id)].map(
      ([id, actual]) => [
        id,
        Map.groupBy(
          actual.filter((context) => context.operation.planId !== undefined),
          (context) => context.operation.planId!,
        ),
      ],
    ),
  );
  const current: CurrentRoundFacts = {
    evaluationRoundId: selection.current.id,
    plannedExecutions: selection.current.plannedExecutions,
    executions: selection.current.executions,
    operations: contexts.filter(
      (context) => context.round.id === selection.current.id,
    ),
  };
  return {
    plans,
    executions,
    operations,
    paths: paths as ReadonlyMap<string, Trace>,
    checks,
    operationsByExecutionPlan,
    current,
  };
}
