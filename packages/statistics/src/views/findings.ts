import {
  collectRoundCheckResults,
  type RoundCheckResult,
} from "../helpers/check-results.js";
import {
  createFindingAliasMap,
  findingSlug,
  findingSubjectKey,
  findingTitle,
  focusFindingSubject,
  registerFindingSlug,
} from "../helpers/finding-identity.js";
import { selectIssues } from "../helpers/issues.js";
import { selectEvaluationRounds } from "../helpers/rounds.js";
import {
  createExperienceLookup,
  createSubjectRegistry,
  sortExperiencesInAuthoredOrder,
} from "../helpers/subjects.js";
import type {
  Experience,
  FindingListItem,
  FindingSubject,
  FindingsView,
  IssueSummary,
  ModelSubject,
  RawEvaluationData,
  ReportSelection,
} from "../types.js";

interface FindingFailureGroup {
  readonly slug: string;
  readonly subject: FindingSubject;
  readonly failures: RoundCheckResult[];
}

/**
 * Generate the concise list of distinct findings observed across selected history.
 * Historical findings remain visible even when there are no current-round failures.
 */
export function generateFindings(
  raw: RawEvaluationData,
  experiences: readonly Experience[],
  report: ReportSelection,
): FindingsView {
  const { current, rounds, releaseIds, asOf, issueAsOf, productId } =
    selectEvaluationRounds(raw, report);
  const subjects = createSubjectRegistry(raw.subjects, raw.subjectAliases);
  const experienceIdsFor = createExperienceLookup(experiences, subjects);
  const aliasMap = createFindingAliasMap(raw.findingAliases);

  const checkResults = rounds.flatMap((round) =>
    collectRoundCheckResults(round, asOf, subjects, experienceIdsFor),
  );
  const failureGroups = groupFailuresBySlug(checkResults, productId, aliasMap);

  return [...failureGroups.values()]
    .map((group) =>
      summarizeFinding(group, {
        currentRoundId: current.id,
        releaseIds,
        experiences,
        subjectById: subjects.subjectById,
        issues: selectIssues(
          group.slug,
          raw.issues,
          raw.issueSnapshots,
          issueAsOf,
        ).map(({ url, status, observedAt }) => ({ url, status, observedAt })),
      }),
    )
    .sort(byCurrentFailuresThenSlug);
}

function groupFailuresBySlug(
  checkResults: readonly RoundCheckResult[],
  productId: string,
  aliasMap: ReadonlyMap<string, string>,
): Map<string, FindingFailureGroup> {
  const slugToKey = new Map<string, string>();
  const groups = new Map<string, FindingFailureGroup>();

  for (const item of checkResults) {
    // Only confirmed product failures establish a finding; passing-only subjects are ignored.
    if (!item.valid || !item.supported || item.outcome !== "failed") continue;

    const subject = focusFindingSubject(productId, {
      checkKind: item.result.checkKind,
      invokingTransitionId: item.invokingTransitionId,
      returningTransitionId: item.returningTransitionId,
      invokingModalityId: item.invokingModalityId,
      returningModalityId: item.returningModalityId,
    });
    if (!subject) continue;

    const slug = findingSlug(subject, aliasMap);
    registerFindingSlug(slugToKey, slug, findingSubjectKey(subject));

    let group = groups.get(slug);
    if (!group) {
      group = { slug, subject, failures: [] };
      groups.set(slug, group);
    }
    group.failures.push(item);
  }

  return groups;
}

function summarizeFinding(
  group: FindingFailureGroup,
  context: {
    currentRoundId: string;
    releaseIds: readonly string[];
    experiences: readonly Experience[];
    subjectById: ReadonlyMap<string, ModelSubject>;
    issues: IssueSummary[];
  },
): FindingListItem {
  const failures = [...group.failures].sort(byRoundThenResultId);
  const currentFailures = failures.filter(
    (item) => item.evaluationRoundId === context.currentRoundId,
  );

  const affectedReleaseSet = new Set(
    currentFailures.map((item) => item.releaseId),
  );
  const affectedReleases = context.releaseIds.filter((releaseId) =>
    affectedReleaseSet.has(releaseId),
  );
  const experienceIds = sortExperiencesInAuthoredOrder(
    currentFailures.flatMap((item) => item.experienceIds),
    context.experiences,
  );

  const firstFailure = failures[0]!;
  return {
    slug: group.slug,
    title: findingTitle(
      group.subject,
      firstFailure.result.checkLabel ?? firstFailure.check.label,
      context.subjectById,
    ),
    checkKind: group.subject.checkKind,
    affectedReleases,
    experienceIds,
    currentFailureCount: currentFailures.length,
    firstFailureRoundFinishedAt: firstFailure.evaluationRoundFinishedAt,
    lastFailureRoundFinishedAt: failures.at(-1)!.evaluationRoundFinishedAt,
    issues: context.issues,
  };
}

function byRoundThenResultId(a: RoundCheckResult, b: RoundCheckResult): number {
  return (
    Date.parse(a.evaluationRoundFinishedAt) -
      Date.parse(b.evaluationRoundFinishedAt) ||
    a.result.id.localeCompare(b.result.id, "en")
  );
}

function byCurrentFailuresThenSlug(
  a: FindingListItem,
  b: FindingListItem,
): number {
  return (
    Number(b.currentFailureCount > 0) - Number(a.currentFailureCount > 0) ||
    a.slug.localeCompare(b.slug, "en")
  );
}
