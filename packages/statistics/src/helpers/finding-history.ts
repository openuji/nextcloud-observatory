import type { CheckDeclaration, Evaluation, Evidence } from "../evidence.js";
import {
  checkResults,
  gapsIn,
  isFailed,
  type CheckResult,
  type FailedCheck,
  type Gap,
} from "./check-results.js";
import { findingSlug, type Finding } from "./findings.js";
import { knownReleases, latestEvaluation } from "./rounds.js";

/** Why the latest round cannot tell whether a problem is gone. */
export type Doubt =
  | Gap
  | Readonly<{ kind: "no-evidence" }>
  | Readonly<{ kind: "not-planned" | "other-input"; case: string; check: string }>;

/** Where a finding stands in the latest round, for a release it was once observed in. */
export type ReleaseState = Readonly<{ release: string }> &
  (
    | Readonly<{ state: "failing" }>
    | Readonly<{ state: "resolved" }>
    | Readonly<{ state: "not-re-evaluated"; reasons: readonly Doubt[] }>
  );

export function releaseStates(evidence: Evidence, finding: Finding): ReleaseState[] {
  return knownReleases(evidence).flatMap((release): ReleaseState[] => {
    const failures = finding.failures.filter(({ evaluation }) => evaluation.release === release);
    if (failures.length === 0) return [];
    return [stateOf(finding, release, failures, latestEvaluation(evidence, release))];
  });
}

function stateOf(
  { slug, latest }: Finding,
  release: string,
  failures: readonly FailedCheck[],
  current: Evaluation | undefined,
): ReleaseState {
  if (!current) return { release, state: "not-re-evaluated", reasons: [{ kind: "no-evidence" }] };
  const results = checkResults(current).filter(({ check }) => expectsTheSame(check, latest.check));
  if (results.some((result) => isFailed(result) && findingSlug(result) === slug)) {
    return { release, state: "failing" };
  }
  const reasons = [
    ...gapsIn(results),
    ...distinctOccurrences(failures).flatMap((failure) => doubtsAbout(failure, slug, results)),
  ];
  return reasons.length === 0
    ? { release, state: "resolved" }
    : { release, state: "not-re-evaluated", reasons };
}

function expectsTheSame(left: CheckDeclaration, right: CheckDeclaration): boolean {
  return (
    left.kind === right.kind &&
    left.invokingTransition === right.invokingTransition &&
    left.returningTransition === right.returningTransition
  );
}

/** Only the occurrence that failed can show the problem is gone, and only if performed the same way. */
function doubtsAbout(failure: FailedCheck, slug: string, results: readonly CheckResult[]): Doubt[] {
  const occurrence = { case: failure.caseId, check: failure.check.id };
  const repeated = results.find((result) => isSameOccurrence(result, failure));
  if (!repeated) return [{ kind: "not-planned", ...occurrence }];
  const isConclusive = repeated.kind === "passed" || repeated.kind === "failed";
  return isConclusive && findingSlug(repeated) !== slug ? [{ kind: "other-input", ...occurrence }] : [];
}

function distinctOccurrences(failures: readonly FailedCheck[]): FailedCheck[] {
  return failures.filter(
    (failure, index) => failures.findIndex((other) => isSameOccurrence(other, failure)) === index,
  );
}

/** Within one release, the case and its declaration tell occurrences apart. */
function isSameOccurrence(left: CheckResult, right: CheckResult): boolean {
  return left.caseId === right.caseId && left.check.id === right.check.id;
}
