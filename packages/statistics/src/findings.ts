import { unique, byId } from "./canonical.js";
import { findingId } from "./correlation.js";
import type { FindingSubject } from "./correlation.js";
import type { ResolvedObservation } from "./observations.js";
import type { VerificationEntry } from "./verification.js";
import type { IssueHistory } from "./issues.js";
import type { SelectedEvaluation } from "./selection.js";
import type { EvaluationInput } from "./schema.js";
import type {
  FindingDetail,
  FindingSummary,
  ObservationRecord,
  Trace,
  Verification,
} from "./types.js";

export interface FindingGroup {
  readonly id: string;
  readonly subject: FindingSubject;
  readonly findingSubjectKey: string;
  readonly observations: readonly ObservationRecord[];
  readonly failures: readonly ObservationRecord[];
}
interface FindingDefinitions {
  readonly subjects: ReadonlyMap<string, EvaluationInput["subjects"][number]>;
}
interface FindingDetailEvidence {
  readonly verifications: readonly VerificationEntry[];
  readonly paths: ReadonlyMap<string, Trace>;
  readonly issues: IssueHistory;
}

/** Identity is established before issues, summaries, details or matrix cells exist. */
export function identifyFindings(
  observations: readonly ResolvedObservation[],
  aliases: ReadonlyMap<string, string>,
) {
  const correlated = observations.filter(
    (
      observation,
    ): observation is ResolvedObservation & {
      subject: FindingSubject;
    } => observation.subject !== undefined,
  );
  const groups = [
    ...Map.groupBy(correlated, ({ findingSubjectKey }) => findingSubjectKey!),
  ]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .flatMap(([key, associated]): FindingGroup[] => {
      const records = associated.map(({ record }) => record).sort(byId);
      const failures = records.filter((record) => record.outcome === "failed");
      return failures.length
        ? [
            {
              id: aliases.get(key) ?? findingId(key),
              subject: associated[0]!.subject,
              findingSubjectKey: key,
              observations: records,
              failures,
            },
          ]
        : [];
    });
  const ids = new Set<string>();
  for (const group of groups) {
    // Preserve the published record's existing collision rules, including reserved keys.
    if (ids.has(group.id) || group.id in Object.prototype)
      throw new Error(`Finding ID collision: ${group.id}`);
    ids.add(group.id);
  }
  const identities: ReadonlyMap<string, string> = new Map(
    groups.map(({ id, findingSubjectKey }) => [findingSubjectKey, id]),
  );
  return { groups, identities };
}

function findingDescription(group: FindingGroup) {
  const observation = group.failures[0]!;
  if ("checkKind" in group.subject) {
    const label =
      observation.type === "check-result"
        ? (observation.checkLabel ?? "Focus restoration")
        : "Focus restoration";
    return {
      label,
      identity: { checkKind: group.subject.checkKind, checkLabel: label },
      expectedBehavior:
        "After the invoked surface closes, focus returns to its invoking control.",
    };
  }
  const label =
    observation.type === "axe-node"
      ? (observation.ruleLabel ?? observation.ruleId)
      : group.subject.ruleId;
  return {
    label,
    identity: {
      observerKind: "axe" as const,
      observerLabel: "axe",
      ruleId: group.subject.ruleId,
      ruleLabel: label,
    },
    expectedBehavior:
      observation.type === "axe-node"
        ? (observation.expectedBehavior ?? null)
        : null,
  };
}

function summarizeFinding(
  group: FindingGroup,
  subjects: FindingDefinitions["subjects"],
  selection: Pick<SelectedEvaluation, "current" | "releaseIds">,
  issues: FindingDetail["issues"],
): FindingSummary {
  const { id, observations, failures, subject } = group;
  const currentFailures = failures.filter(
    (record) => record.evaluationRoundId === selection.current.id,
  );
  const failureDates = failures
    .map((record) => record.evaluationRoundFinishedAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const evaluatedDates = observations
    .filter((record) =>
      ["passed", "failed", "unverifiable"].includes(record.outcome),
    )
    .map((record) => record.evaluationRoundFinishedAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const subjectId =
    "controlId" in subject ? subject.controlId : subject.invokingTransitionId;
  const titleSubject = subjects.get(subjectId)?.label;
  const descriptions = findingDescription(group);
  const affected = new Set(currentFailures.map((record) => record.releaseId));
  return {
    id,
    title: `${descriptions.label}${titleSubject ? `: ${titleSubject}` : ""}`,
    ...descriptions.identity,
    affectedReleases: selection.releaseIds.filter((releaseId) =>
      affected.has(releaseId),
    ),
    experienceIds: unique(
      observations.flatMap((record) => record.experienceIds),
    ),
    journeyIds: unique(observations.flatMap((record) => record.journeyIds)),
    currentExperienceIds: unique(
      currentFailures.flatMap((record) => record.experienceIds),
    ),
    currentJourneyIds: unique(
      currentFailures.flatMap((record) => record.journeyIds),
    ),
    failureObservationCount: currentFailures.length,
    firstFailureRoundFinishedAt: failureDates[0]!,
    lastFailureRoundFinishedAt: failureDates.at(-1)!,
    lastEvaluatedRoundFinishedAt: evaluatedDates.at(-1)!,
    issues: issues.map((issue) => issue.summary),
    detailHref: `findings/${id}.json`,
  };
}

function verificationHistory(
  entries: readonly VerificationEntry[],
  selection: Pick<SelectedEvaluation, "evaluationRounds" | "releaseIds">,
): Verification[] {
  const byRound = new Map(
    [...Map.groupBy(entries, (entry) => entry.evaluationRoundId)].map(
      ([evaluationRoundId, items]) => [
        evaluationRoundId,
        Map.groupBy(items, (entry) => entry.releaseId),
      ],
    ),
  );
  return selection.evaluationRounds.flatMap((round) =>
    selection.releaseIds.map((releaseId) => {
      const results: Verification["results"] = {
        passed: [],
        failed: [],
        unverifiable: [],
        "not-applicable": [],
        "not-executed": [],
        "missing-result": [],
      };
      for (const entry of byRound.get(round.id)?.get(releaseId) ?? [])
        results[entry.outcome].push(entry.ref);
      for (const refs of Object.values(results)) refs.sort(byId);
      return { evaluationRoundId: round.id, releaseId, results };
    }),
  );
}

function reproductionPaths(
  failures: readonly ObservationRecord[],
  currentRoundId: string,
): FindingDetail["reproductionPaths"] {
  const memberships = failures.flatMap((record) =>
    record.pathIds.map((pathId) => ({ pathId, record })),
  );
  return [...Map.groupBy(memberships, (membership) => membership.pathId)]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([pathId, associated]) => ({
      pathId,
      observationIds: associated.map(({ record }) => record.id).sort(),
      current: associated.some(
        ({ record }) => record.evaluationRoundId === currentRoundId,
      ),
    }));
}

export function projectFindingSummaries(
  groups: readonly FindingGroup[],
  selection: Pick<SelectedEvaluation, "current" | "releaseIds">,
  issues: IssueHistory,
  definitions: FindingDefinitions,
): FindingSummary[] {
  return groups
    .map((group) =>
      summarizeFinding(
        group,
        definitions.subjects,
        selection,
        issues.get(group.id) ?? [],
      ),
    )
    .sort(
      (a, b) =>
        Number(b.failureObservationCount > 0) -
          Number(a.failureObservationCount > 0) || byId(a, b),
    );
}

function projectFindingDetail(
  group: FindingGroup,
  summary: FindingSummary,
  { verifications, paths, issues }: FindingDetailEvidence,
  selection: Pick<
    SelectedEvaluation,
    "current" | "evaluationRounds" | "releaseIds"
  >,
  definitions: FindingDefinitions,
): FindingDetail {
  const { subject } = group;
  const history = verificationHistory(verifications, selection);
  const traceIds = unique([
    ...group.observations.flatMap((record) => record.pathIds),
    ...history.flatMap((verification) =>
      Object.values(verification.results).flatMap((refs) =>
        refs.flatMap((ref) => ref.pathIds),
      ),
    ),
  ]);
  return {
    schemaVersion: 2,
    publicationRevision: "",
    evaluationRoundId: selection.current.id,
    summary,
    correlationVersion: 2,
    findingSubject: subject,
    findingSubjectKey: group.findingSubjectKey,
    sourceRefs: unique(
      "controlId" in subject
        ? [subject.controlId]
        : [subject.invokingTransitionId, subject.returningTransitionId],
    ).map((id) => definitions.subjects.get(id)!),
    expectedBehavior: findingDescription(group).expectedBehavior,
    observations: [...group.observations],
    paths: traceIds.map((pathId) => paths.get(pathId)!),
    reproductionPaths: reproductionPaths(group.failures, selection.current.id),
    verification: history.filter(
      (verification) => verification.evaluationRoundId === selection.current.id,
    ),
    history,
    issues: issues.get(group.id) ?? [],
  };
}

export function projectFindingDetails(
  groups: readonly FindingGroup[],
  summaries: readonly FindingSummary[],
  evidence: FindingDetailEvidence,
  selection: Pick<
    SelectedEvaluation,
    "current" | "evaluationRounds" | "releaseIds"
  >,
  definitions: FindingDefinitions,
): Record<string, FindingDetail> {
  const summariesById = new Map(
    summaries.map((summary) => [summary.id, summary]),
  );
  const bySubject = Map.groupBy(
    evidence.verifications,
    (entry) => entry.findingSubjectKey,
  );
  return Object.fromEntries(
    groups.map((group) => [
      group.id,
      projectFindingDetail(
        group,
        summariesById.get(group.id)!,
        {
          ...evidence,
          verifications: bySubject.get(group.findingSubjectKey) ?? [],
        },
        selection,
        definitions,
      ),
    ]),
  );
}
