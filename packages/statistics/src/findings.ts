import { canonical, unique, byId } from "./canonical.js";
import { findingId } from "./correlation.js";
import type { PreparedInput } from "./normalize.js";
import type { CollectedEvidence, VerificationEntry } from "./observations.js";
import type { SelectedEvaluation } from "./selection.js";
import type { IssueAssociations, IssueSnapshots, Method } from "./schema.js";
import type {
  FindingDetail,
  FindingSummary,
  ObservationRecord,
  Verification,
} from "./types.js";

interface CorrelatedGroup {
  readonly key: string;
  readonly observations: readonly ObservationRecord[];
  readonly failures: readonly ObservationRecord[];
}
export interface FindingCatalogue {
  readonly details: Readonly<Record<string, FindingDetail>>;
  readonly summaries: readonly FindingSummary[];
  readonly idsByCandidateKey: ReadonlyMap<string, string>;
}
type SemanticSubject = Pick<
  FindingDetail["semanticSubject"],
  "roles" | "context"
> & {
  modalities?: Record<string, string>;
};
export function groupCorrelatedObservations(
  records: readonly ObservationRecord[],
  keys: ReadonlyMap<string, string>,
): CorrelatedGroup[] {
  const correlated = records.flatMap((record) => {
    const key = keys.get(record.id);
    return key ? [{ key, record }] : [];
  });
  return [...Map.groupBy(correlated, (item) => item.key)]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([key, group]) => {
      const observations = group.map((item) => item.record).sort(byId);
      return {
        key,
        observations,
        failures: observations.filter((record) => record.outcome === "failed"),
      };
    });
}

function resolveIssueHistory(
  associations: Readonly<IssueAssociations>,
  snapshots: Readonly<IssueSnapshots>,
  asOf: string,
) {
  const associationsByFinding = Map.groupBy(
    associations.associations,
    (association) => association.findingId,
  );
  const eligibleSnapshots = snapshots.filter(
    (snapshot) => Date.parse(snapshot.observedAt) <= Date.parse(asOf),
  );
  const snapshotsByUrl = Map.groupBy(
    eligibleSnapshots,
    (snapshot) => snapshot.url,
  );
  const histories = new Map(
    [...snapshotsByUrl].map(([url, history]) => {
      const distinct = [
        ...new Map(
          history.map((snapshot) => [canonical(snapshot), snapshot]),
        ).values(),
      ].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
      const latest = distinct.at(-1)!;
      return [
        url,
        {
          summary: {
            url,
            status: latest.status,
            observedAt: latest.observedAt,
          },
          snapshots: distinct.map(({ status, observedAt }) => ({
            status,
            observedAt,
          })),
        },
      ] as const;
    }),
  );
  return new Map(
    [...associationsByFinding].map(([id, links]) => [
      id,
      unique(links.map((link) => link.url)).map(
        (url): FindingDetail["issues"][number] =>
          histories.get(url) ?? {
            summary: { url, status: "unknown", observedAt: null },
            snapshots: [],
          },
      ),
    ]),
  );
}

function summarizeFinding(
  id: string,
  group: CorrelatedGroup,
  semantic: SemanticSubject,
  method: Readonly<Method>,
  data: PreparedInput,
  selection: SelectedEvaluation,
  issues: FindingDetail["issues"],
): FindingSummary {
  const { observations, failures } = group;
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
  const titleSubject = data.subjects.get(
    semantic.roles.control ?? semantic.roles.invoking ?? "",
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
  selection: SelectedEvaluation,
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

function buildFindingDetail(
  group: CorrelatedGroup,
  data: PreparedInput,
  evidence: CollectedEvidence,
  selection: SelectedEvaluation,
  issuesByFinding: ReadonlyMap<string, FindingDetail["issues"]>,
): FindingDetail {
  const id = data.aliasKeys.get(group.key) ?? findingId(group.key);
  const method = data.methods.get(group.failures[0]!.methodId)!;
  const semantic = JSON.parse(group.key) as SemanticSubject;
  const issues = issuesByFinding.get(id) ?? [];
  const summary = summarizeFinding(
    id,
    group,
    semantic,
    method,
    data,
    selection,
    issues,
  );
  const history = verificationHistory(
    evidence.verifications.get(group.key) ?? [],
    selection,
  );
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
      candidateKey: group.key,
      roles: semantic.roles,
      context: semantic.context,
      actualModalities: semantic.modalities ?? {},
      sourceRefs: unique(Object.values(semantic.roles)).map((subjectId) =>
        data.subjects.get(subjectId)!,
      ),
    },
    expectedBehavior: method.expectedBehavior,
    observations: [...group.observations],
    paths: traceIds.map((pathId) => evidence.paths.get(pathId)!),
    reproductionPaths: reproductionPaths(group.failures, selection.current.id),
    verification: history.filter(
      (verification) => verification.cycleId === selection.current.id,
    ),
    history,
    issues,
  };
}

export function buildFindings(
  data: PreparedInput,
  evidence: CollectedEvidence,
  selection: SelectedEvaluation,
): FindingCatalogue {
  const groups = groupCorrelatedObservations(
    evidence.records,
    evidence.keys,
  ).filter((group) => group.failures.length > 0);
  const issues = resolveIssueHistory(
    data.issues,
    data.snapshots,
    selection.issueAsOf,
  );
  const catalogue = groups.map((group) =>
    buildFindingDetail(group, data, evidence, selection, issues),
  );
  // A checked builder must reject colliding IDs rather than silently overwrite them.
  const details: Record<string, FindingDetail> = {};
  for (const detail of catalogue) {
    if (details[detail.summary.id])
      throw new Error(`Finding ID collision: ${detail.summary.id}`);
    details[detail.summary.id] = detail;
  }
  const summaries = catalogue
    .map((detail) => detail.summary)
    .sort(
      (a, b) =>
        Number(b.failureObservationCount > 0) -
          Number(a.failureObservationCount > 0) || byId(a, b),
    );
  const idsByCandidateKey: ReadonlyMap<string, string> = new Map(
    catalogue.map((detail) => [
      detail.semanticSubject.candidateKey,
      detail.summary.id,
    ]),
  );
  return { details, summaries, idsByCandidateKey };
}
