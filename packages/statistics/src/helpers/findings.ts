import { createHash } from "node:crypto";
import type { CheckDeclaration, Evaluation, Evidence } from "../evidence.js";
import { checkResults, isFailed, type FailedCheck, type ObservedCheck } from "./check-results.js";
import { chronological } from "./rounds.js";

/** One problem, however many rounds, releases and cases it was observed in. */
export type Finding = Readonly<{
  slug: string;
  first: FailedCheck;
  latest: FailedCheck;
  failures: readonly FailedCheck[];
}>;

const checkLabels: Readonly<Record<CheckDeclaration["kind"], string>> = {
  "focus-restore": "Focus restoration",
};

/** Identity is what was checked and how it was performed; labels, releases and cases do not matter. */
export function findingSlug({ check, performance }: ObservedCheck): string {
  const { invoking, returning } = performance;
  const identity = [check.kind, invoking.transition, invoking.input, returning.transition, returning.input];
  return `f-${createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 12)}`;
}

/** Findings in the order they were first observed. */
export function findingsIn(evidence: Evidence): Finding[] {
  const findings = new Map<string, Finding>();
  for (const failure of chronological(evidence).flatMap(checkResults).filter(isFailed)) {
    const slug = findingSlug(failure);
    const { first = failure, failures = [] } = findings.get(slug) ?? {};
    findings.set(slug, { slug, first, latest: failure, failures: [...failures, failure] });
  }
  return [...findings.values()];
}

export function findingTitle({ latest }: Finding): string {
  const { evaluation, check } = latest;
  return `${checkLabels[check.kind]}: ${transitionLabel(evaluation, check.invokingTransition)}`;
}

export function transitionLabel({ transitions }: Evaluation, transition: string): string {
  return transitions[transition] ?? transition;
}
