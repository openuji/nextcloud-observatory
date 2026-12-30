import type {
  CheckDeclaration,
  Evaluation,
  Execution,
  Observation,
  Outcome,
  Step,
  Trace,
} from "../evidence.js";

/** One declared check of one case, in one release and round. */
type CheckOccurrence = Readonly<{ evaluation: Evaluation; caseId: string; check: CheckDeclaration }>;

/** The interaction an observation is about; `steps` lead up to and include the returning step. */
export type Performance = Readonly<{
  invoking: Step;
  returning: Step;
  steps: readonly Step[];
  trace: Trace;
}>;

type Observed = Readonly<{ performance: Performance }> & Outcome;
type Unobserved =
  | Readonly<{ kind: "not-started" | "not-reached"; reason: string }>
  | Readonly<{ kind: "no-result" }>;

export type CheckResult = CheckOccurrence & (Observed | Unobserved);
export type ObservedCheck = CheckOccurrence & Observed;
export type FailedCheck = Extract<ObservedCheck, { kind: "failed" }>;

/** Why a declared check neither passed nor failed. */
export type Gap = Readonly<{ case: string; check: string }> &
  (Readonly<{ kind: "unverifiable" | "not-reached" | "not-started"; reason: string }> | Readonly<{ kind: "no-result" }>);

/** Every declared check of an evaluation has exactly one result, whether or not it was observed. */
export function checkResults(evaluation: Evaluation): CheckResult[] {
  return evaluation.cases.flatMap(({ id, checks, execution }) =>
    checks.map((check) => ({ evaluation, caseId: id, check, ...resultOf(check, execution) })),
  );
}

export function isObserved(result: CheckResult): result is ObservedCheck {
  return "performance" in result;
}

export function isFailed(result: CheckResult): result is FailedCheck {
  return result.kind === "failed";
}

export function gapsIn(results: readonly CheckResult[]): Gap[] {
  return results.flatMap((result): Gap[] => {
    const occurrence = { case: result.caseId, check: result.check.id };
    switch (result.kind) {
      case "passed":
      case "failed":
        return [];
      case "no-result":
        return [{ ...occurrence, kind: result.kind }];
      default:
        return [{ ...occurrence, kind: result.kind, reason: result.reason }];
    }
  });
}

function resultOf(check: CheckDeclaration, execution: Execution): Observed | Unobserved {
  if (execution.kind === "not-started") return { kind: "not-started", reason: execution.reason };
  const observation = execution.observations.find((candidate) => candidate.check === check.id);
  if (observation) {
    return { ...observation.outcome, performance: performanceOf(observation, execution.steps, execution.trace) };
  }
  return execution.kind === "interrupted"
    ? { kind: "not-reached", reason: execution.reason }
    : { kind: "no-result" };
}

function performanceOf(observation: Observation, steps: readonly Step[], trace: Trace): Performance {
  const returning = stepById(steps, observation.returningStep);
  return {
    invoking: stepById(steps, observation.invokingStep),
    returning,
    steps: steps.slice(0, steps.indexOf(returning) + 1),
    trace,
  };
}

function stepById(steps: readonly Step[], id: string): Step {
  const step = steps.find((candidate) => candidate.id === id);
  if (!step) throw new Error(`Observation refers to step "${id}", which validated evidence cannot do`);
  return step;
}
