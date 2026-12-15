import { canonical, byId } from "./canonical.js";
import { selectionSchema } from "./schema.js";
import type { PreparedInput } from "./normalize.js";
import type { Cycle, ReportSelection } from "./schema.js";

const timeOrder = (a: Cycle, b: Cycle) =>
  Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!) || byId(a, b);

export function selectEvaluation(
  data: PreparedInput,
  requested: Readonly<ReportSelection>,
) {
  const selection = selectionSchema.parse(requested);
  const issueAsOf = selection.issueAsOf ?? selection.asOf;
  if (Date.parse(issueAsOf) > Date.parse(selection.asOf))
    throw new Error("Issue as-of cannot be later than report as-of");
  if (selection.productId !== data.evaluations.productId)
    throw new Error("Selected product does not match input");
  const availableCycles = data.evaluations.cycles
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
    releaseIds: data.evaluations.releases.map((release) => release.id),
  };
}
export type SelectedEvaluation = Readonly<ReturnType<typeof selectEvaluation>>;
