import { unique, byId } from "./canonical.js";
import { findingId } from "./correlation.js";
import type { SemanticCandidate } from "./correlation.js";
import type { ResolvedObservation } from "./observations.js";
import type { VerificationEntry } from "./verification.js";
import type { IssueHistory } from "./issues.js";
import type { SelectedEvaluation } from "./selection.js";
import type { EvaluationInput, Method } from "./schema.js";
import type {
  FindingDetail,
  FindingSummary,
  ObservationRecord,
  Trace,
  Verification,
} from "./types.js";

export interface FindingGroup {
  readonly id: string;
  readonly candidate: SemanticCandidate;
  readonly observations: readonly ObservationRecord[];
  readonly failures: readonly ObservationRecord[];
}
interface FindingDefinitions {
  readonly methods: ReadonlyMap<string, Method>;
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
    (observation): observation is ResolvedObservation & {
      candidate: SemanticCandidate;
    } => observation.candidate !== undefined,
  );
  const groups = [...Map.groupBy(correlated, ({ candidate }) => candidate.key)]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .flatMap(([key, associated]): FindingGroup[] => {
      const records = associated.map(({ record }) => record).sort(byId);
      const failures = records.filter((record) => record.outcome === "failed");
      return failures.length
        ? [{
            id: aliases.get(key) ?? findingId(key),
            candidate: associated[0]!.candidate,
            observations: records,
            failures,
          }]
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
    groups.map(({ id, candidate }) => [candidate.key, id]),
  );
  return { groups, identities };
}

function summarizeFinding(
  group: FindingGroup,
  method: Readonly<Method>,
  subjects: FindingDefinitions["subjects"],
  selection: Pick<SelectedEvaluation, "current" | "releaseIds">,
  issues: FindingDetail["issues"],
): FindingSummary {
  const { id, observations, failures, candidate } = group;
  const currentFailures = failures.filter(
    (record) => record.cycleId === selection.current.id,
  );
  const failureDates = failures
    .map((record) => record.cycleFinishedAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const evaluatedDates = observations
    .filter((record) =>
      ["passed", "failed", "unverifiable"].includes(record.outcome),
    )
    .map((record) => record.cycleFinishedAt)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const titleSubject = subjects.get(
    candidate.roles.control ?? candidate.roles.invoking ?? "",
  )?.label;
  const affected = new Set(currentFailures.map((record) => record.releaseId));
  return {
    id,
    title: `${method.label}${titleSubject ? `: ${titleSubject}` : ""}`,
    methodId: method.id,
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
    firstFailureCycleFinishedAt: failureDates[0]!,
    lastFailureCycleFinishedAt: failureDates.at(-1)!,
    lastEvaluatedCycleFinishedAt: evaluatedDates.at(-1)!,
    issues: issues.map((issue) => issue.summary),
    detailHref: `findings/${id}.json`,
  };
}

function verificationHistory(
  entries: readonly VerificationEntry[],
  selection: Pick<SelectedEvaluation, "cycles" | "releaseIds">,
): Verification[] {
  const byCycle = new Map(
    [...Map.groupBy(entries, (entry) => entry.cycleId)].map(
      ([cycleId, items]) => [
        cycleId,
        Map.groupBy(items, (entry) => entry.releaseId),
      ],
    ),
  );
  return selection.cycles.flatMap((cycle) =>
    selection.releaseIds.map((releaseId) => {
      const results: Verification["results"] = {
        passed: [],
        failed: [],
        unverifiable: [],
        "not-applicable": [],
        "not-executed": [],
        "missing-result": [],
      };
      for (const entry of byCycle.get(cycle.id)?.get(releaseId) ?? [])
        results[entry.outcome].push(entry.ref);
      for (const refs of Object.values(results)) refs.sort(byId);
      return { cycleId: cycle.id, releaseId, results };
    }),
  );
}

function reproductionPaths(
  failures: readonly ObservationRecord[],
  currentCycleId: string,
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
        ({ record }) => record.cycleId === currentCycleId,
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
    .map((group) => summarizeFinding(
      group, definitions.methods.get(group.failures[0]!.methodId)!,
      definitions.subjects, selection, issues.get(group.id) ?? [],
    ))
    .sort((a, b) =>
      Number(b.failureObservationCount > 0) -
        Number(a.failureObservationCount > 0) || byId(a, b),
    );
}

function projectFindingDetail(
  group: FindingGroup,
  summary: FindingSummary,
  { verifications, paths, issues }: FindingDetailEvidence,
  selection: Pick<SelectedEvaluation, "current" | "cycles" | "releaseIds">,
  definitions: FindingDefinitions,
): FindingDetail {
  const { candidate } = group;
  const method = definitions.methods.get(group.failures[0]!.methodId)!;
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
    schemaVersion: 1,
    publicationRevision: "",
    cycleId: selection.current.id,
    summary,
    semanticSubject: {
      correlationVersion: 1,
      candidateKey: candidate.key,
      roles: candidate.roles,
      context: candidate.context,
      actualModalities: candidate.actualModalities,
      sourceRefs: unique(Object.values(candidate.roles)).map((subjectId) =>
        definitions.subjects.get(subjectId)!,
      ),
    },
    expectedBehavior: method.expectedBehavior,
    observations: [...group.observations],
    paths: traceIds.map((pathId) => paths.get(pathId)!),
    reproductionPaths: reproductionPaths(group.failures, selection.current.id),
    verification: history.filter(
      (verification) => verification.cycleId === selection.current.id,
    ),
    history,
    issues: issues.get(group.id) ?? [],
  };
}

export function projectFindingDetails(
  groups: readonly FindingGroup[],
  summaries: readonly FindingSummary[],
  evidence: FindingDetailEvidence,
  selection: Pick<SelectedEvaluation, "current" | "cycles" | "releaseIds">,
  definitions: FindingDefinitions,
): Record<string, FindingDetail> {
  const summariesById = new Map(summaries.map((summary) => [summary.id, summary]));
  const byCandidate = Map.groupBy(evidence.verifications, (entry) => entry.key);
  return Object.fromEntries(
    groups.map((group) => [
      group.id,
      projectFindingDetail(
        group, summariesById.get(group.id)!,
        { ...evidence, verifications: byCandidate.get(group.candidate.key) ?? [] },
        selection, definitions,
      ),
    ]),
  );
}
