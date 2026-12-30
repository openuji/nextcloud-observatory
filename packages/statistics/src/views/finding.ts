import type { Experience, IssueLink } from "../authored.js";
import type { Action, CheckDeclaration, Evaluation, Evidence, Outcome, Step, Trace } from "../evidence.js";
import { checkResults, isObserved, type FailedCheck, type ObservedCheck } from "../helpers/check-results.js";
import { experiencesOf, type ExperienceRef } from "../helpers/experience-membership.js";
import { releaseStates, type ReleaseState } from "../helpers/finding-history.js";
import { findingsIn, findingSlug, findingTitle, transitionLabel, type Finding } from "../helpers/findings.js";
import { chronological } from "../helpers/rounds.js";

type PerformedTransition = Readonly<{ transition: string; label: string; input: Step["input"] }>;

export type FindingObservation = Readonly<{
  round: string;
  finishedAt: string;
  release: string;
  case: string;
  check: string;
  outcome: Outcome;
  trace: Trace;
}>;

export type Reproduction = Readonly<{
  release: string;
  round: string;
  observed: string;
  steps: readonly Readonly<{ label: string; input: Step["input"]; actions: readonly Action[] }>[];
}>;

export type FindingDetail = Readonly<{
  slug: string;
  title: string;
  check: CheckDeclaration["kind"];
  expected: string;
  invoking: PerformedTransition;
  returning: PerformedTransition;
  experiences: readonly ExperienceRef[];
  releases: readonly ReleaseState[];
  firstSeen: string;
  lastSeen: string;
  issues: readonly string[];
  observations: readonly FindingObservation[];
  reproductions: readonly Reproduction[];
}>;

export type FindingDetailsView = Readonly<Record<string, FindingDetail>>;

const expectedBehaviour: Readonly<Record<CheckDeclaration["kind"], string>> = {
  "focus-restore": "When the opened surface closes, focus returns to the control that opened it.",
};

/** Each problem with everything observed about it and how to reproduce it, by slug. */
export function generateFindingDetails(
  evidence: Evidence,
  experiences: readonly Experience[],
  issues: readonly IssueLink[],
): FindingDetailsView {
  return Object.fromEntries(
    findingsIn(evidence).map((finding) => [finding.slug, detailOf(finding, evidence, experiences, issues)]),
  );
}

function detailOf(
  finding: Finding,
  evidence: Evidence,
  experiences: readonly Experience[],
  issues: readonly IssueLink[],
): FindingDetail {
  const { evaluation, check, performance } = finding.latest;
  return {
    slug: finding.slug,
    title: findingTitle(finding),
    check: check.kind,
    expected: expectedBehaviour[check.kind],
    invoking: performedTransition(evaluation, performance.invoking),
    returning: performedTransition(evaluation, performance.returning),
    experiences: experiencesOf(check, experiences),
    releases: releaseStates(evidence, finding),
    firstSeen: finding.first.evaluation.round.finishedAt,
    lastSeen: evaluation.round.finishedAt,
    issues: issues.filter(({ findingSlug }) => findingSlug === finding.slug).map(({ url }) => url),
    observations: chronological(evidence)
      .flatMap(checkResults)
      .filter(isObserved)
      .filter((result) => findingSlug(result) === finding.slug)
      .map(observationOf),
    reproductions: latestFailurePerRelease(finding).map(reproductionOf),
  };
}

function performedTransition(evaluation: Evaluation, { transition, input }: Step): PerformedTransition {
  return { transition, label: transitionLabel(evaluation, transition), input };
}

function observationOf(result: ObservedCheck): FindingObservation {
  const { round, release } = result.evaluation;
  return {
    round: round.id,
    finishedAt: round.finishedAt,
    release,
    case: result.caseId,
    check: result.check.id,
    outcome: outcomeOf(result),
    trace: result.performance.trace,
  };
}

function outcomeOf(result: ObservedCheck): Outcome {
  switch (result.kind) {
    case "passed":
      return { kind: "passed" };
    case "failed":
      return { kind: "failed", observed: result.observed };
    case "unverifiable":
      return { kind: "unverifiable", reason: result.reason };
  }
}

function latestFailurePerRelease({ failures }: Finding): FailedCheck[] {
  return [...new Map(failures.map((failure) => [failure.evaluation.release, failure])).values()];
}

function reproductionOf({ evaluation, observed, performance }: FailedCheck): Reproduction {
  return {
    release: evaluation.release,
    round: evaluation.round.id,
    observed,
    steps: performance.steps.map(({ transition, input, actions }) => ({
      label: transitionLabel(evaluation, transition),
      input,
      actions,
    })),
  };
}
