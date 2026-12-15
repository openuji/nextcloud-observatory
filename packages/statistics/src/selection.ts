import { canonical, byId } from "./canonical.js";
import { selectionSchema } from "./schema.js";
import type {
  EvaluationRound,
  EvaluationInput,
  ReportSelection,
} from "./schema.js";

const timeOrder = (a: EvaluationRound, b: EvaluationRound) =>
  Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!) || byId(a, b);

export function selectEvaluation(
  evaluation: Pick<
    EvaluationInput,
    "productId" | "evaluationRounds" | "releases"
  >,
  requested: Readonly<ReportSelection>,
) {
  const selection = selectionSchema.parse(requested);
  const issueAsOf = selection.issueAsOf ?? selection.asOf;
  if (Date.parse(issueAsOf) > Date.parse(selection.asOf))
    throw new Error("Issue as-of cannot be later than report as-of");
  if (selection.productId !== evaluation.productId)
    throw new Error("Selected product does not match input");
  const availableRounds = evaluation.evaluationRounds
    .filter(
      (round) =>
        round.productId === selection.productId &&
        round.population === selection.population &&
        canonical(round.scope) === canonical(selection.scope) &&
        round.finishedAt &&
        Date.parse(round.finishedAt) <= Date.parse(selection.asOf),
    )
    .sort(timeOrder);
  const current = selection.evaluationRoundId
    ? availableRounds.find((round) => round.id === selection.evaluationRoundId)
    : availableRounds.at(-1);
  if (!current)
    throw new Error(
      "No completed round in the selected scope at or before as-of",
    );
  return {
    ...selection,
    issueAsOf,
    current,
    evaluationRounds: availableRounds.slice(
      0,
      availableRounds.indexOf(current) + 1,
    ),
    releaseIds: evaluation.releases.map((release) => release.id),
  };
}
export type SelectedEvaluation = Readonly<ReturnType<typeof selectEvaluation>>;
