import type { Experience, IssueLink } from "../authored.js";
import type { CheckDeclaration, Evidence } from "../evidence.js";
import { experiencesOf, type ExperienceRef } from "../helpers/experience-membership.js";
import { releaseStates, type ReleaseState } from "../helpers/finding-history.js";
import { findingsIn, findingTitle } from "../helpers/findings.js";

export type FindingListItem = Readonly<{
  slug: string;
  title: string;
  check: CheckDeclaration["kind"];
  experiences: readonly ExperienceRef[];
  releases: readonly ReleaseState[];
  firstSeen: string;
  lastSeen: string;
  issues: readonly string[];
}>;

export type FindingsView = readonly FindingListItem[];

/** Every problem observed in any round, in the order they were first seen. */
export function generateFindings(
  evidence: Evidence,
  experiences: readonly Experience[],
  issues: readonly IssueLink[],
): FindingsView {
  return findingsIn(evidence).map((finding) => ({
    slug: finding.slug,
    title: findingTitle(finding),
    check: finding.latest.check.kind,
    experiences: experiencesOf(finding.latest.check, experiences),
    releases: releaseStates(evidence, finding),
    firstSeen: finding.first.evaluation.round.finishedAt,
    lastSeen: finding.latest.evaluation.round.finishedAt,
    issues: issues.filter(({ findingSlug }) => findingSlug === finding.slug).map(({ url }) => url),
  }));
}
