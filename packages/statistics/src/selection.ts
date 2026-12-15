import { canonical, byId } from "./canonical.js";
import { selectionSchema } from "./schema.js";
import type { Check, Cycle, EvaluationInput, ReportSelection } from "./schema.js";
import type { OperationContext, Trace } from "./types.js";

const timeOrder = (a: Cycle, b: Cycle) =>
  Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!) || byId(a, b);

export function selectEvaluation(
  evaluation: Pick<EvaluationInput, "productId" | "cycles" | "releases">,
  requested: Readonly<ReportSelection>,
) {
  const selection = selectionSchema.parse(requested);
  const issueAsOf = selection.issueAsOf ?? selection.asOf;
  if (Date.parse(issueAsOf) > Date.parse(selection.asOf))
    throw new Error("Issue as-of cannot be later than report as-of");
  if (selection.productId !== evaluation.productId)
    throw new Error("Selected product does not match input");
  const availableCycles = evaluation.cycles
    .filter(
      (cycle) =>
        cycle.productId === selection.productId &&
        cycle.population === selection.population &&
        canonical(cycle.scope) === canonical(selection.scope) &&
        cycle.finishedAt &&
        Date.parse(cycle.finishedAt) <= Date.parse(selection.asOf),
    )
    .sort(timeOrder);
  const current = selection.cycleId
    ? availableCycles.find((cycle) => cycle.id === selection.cycleId)
    : availableCycles.at(-1);
  if (!current)
    throw new Error(
      "No completed cycle in the selected scope at or before as-of",
    );
  return {
    ...selection,
    issueAsOf,
    current,
    cycles: availableCycles.slice(0, availableCycles.indexOf(current) + 1),
    releaseIds: evaluation.releases.map((release) => release.id),
  };
}
export type SelectedEvaluation = Readonly<ReturnType<typeof selectEvaluation>>;

export type PlannedSlot = Readonly<Pick<OperationContext, "cycle" | "slot">>;
export type ExecutionContext = PlannedSlot &
  Readonly<Pick<OperationContext, "execution">>;
export interface CurrentCycleFacts {
  readonly cycleId: string;
  readonly slots: Readonly<Cycle["slots"]>;
  readonly executions: Readonly<Cycle["executions"]>;
  readonly operations: readonly OperationContext[];
}

/** Index only the selected history; consumers receive the relations they use. */
export function selectedFacts(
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
