import type { Check, Cycle } from "./schema.js";
import type { SelectedEvaluation } from "./selection.js";
import type { OperationContext, Trace } from "./types.js";

export type PlannedSlot = Readonly<Pick<OperationContext, "cycle" | "slot">>;
export type ExecutionContext = PlannedSlot &
  Readonly<Pick<OperationContext, "execution">>;
export interface PlannedExecutionScope {
  readonly plans: readonly PlannedSlot[];
  readonly executions: readonly ExecutionContext[];
}
export interface CurrentCycleFacts {
  readonly cycleId: string;
  readonly slots: Readonly<Cycle["slots"]>;
  readonly executions: Readonly<Cycle["executions"]>;
  readonly operations: readonly OperationContext[];
}

/** Index only the selected history; consumers receive the relations they use. */
export function buildExecutionView(
  selection: Pick<SelectedEvaluation, "cycles" | "current">,
) {
  const plans: PlannedSlot[] = selection.cycles.flatMap((cycle) =>
    cycle.slots.map((slot) => ({ cycle, slot })),
  );
  const slots = new Map(plans.map(({ slot }) => [slot.id, slot]));
  const executions: ExecutionContext[] = selection.cycles.flatMap((cycle) =>
    cycle.executions.map((execution) => ({
      cycle,
      execution,
      slot: slots.get(execution.slotId)!,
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
    plans.flatMap(({ slot }) =>
      slot.checks.map((check) => [check.id, check] as const),
    ),
  );
  const operationsByExecutionPlan: ReadonlyMap<
    string, ReadonlyMap<string, readonly OperationContext[]>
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
  const current: CurrentCycleFacts = {
    cycleId: selection.current.id,
    slots: selection.current.slots,
    executions: selection.current.executions,
    operations: contexts.filter(
      (context) => context.cycle.id === selection.current.id,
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
