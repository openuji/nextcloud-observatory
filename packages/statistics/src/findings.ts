import { canonical, unique, byId } from "./canonical.js";
import { findingId } from "./correlation.js";
import type { PreparedInput } from "./normalize.js";
import type { CollectedEvidence } from "./observations.js";
import type { Cycle } from "./schema.js";
import type {
  FindingDetail,
  FindingSummary,
  ObservationRecord,
  Verification,
} from "./types.js";

const emptyResults = (): Verification["results"] => ({
  passed: [],
  failed: [],
  unverifiable: [],
  "not-applicable": [],
  "not-executed": [],
  "missing-result": [],
});

export function buildFindings(
  data: PreparedInput,
  evidence: CollectedEvidence,
  cycles: Cycle[],
  selected: Cycle,
  releaseIds: string[],
  issueAsOf: string,
) {
  const { records, keys, verifications, paths } = evidence;
  const groups = new Map<string, ObservationRecord[]>();
  for (const record of records) {
    const key = keys.get(record.id);
    if (key) groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  const details: Record<string, FindingDetail> = {};
  const summaries: FindingSummary[] = [];
  for (const [key, observations] of [...groups.entries()].sort(([a], [b]) =>
    a.localeCompare(b, "en"),
  )) {
    observations.sort(byId);
    const failures = observations.filter((o) => o.outcome === "failed");
    if (!failures.length) continue;
    const id = data.aliasKeys.get(key) ?? findingId(key);
    if (details[id]) throw new Error(`Finding ID collision: ${id}`);
    const first = failures[0]!;
    const method = data.methods.get(first.methodId)!;
    const currentFailures = failures.filter((o) => o.cycleId === selected.id);
    const issueUrls = unique(
      data.issues.associations
        .filter((a) => a.findingId === id)
        .map((a) => a.url),
    );
    const issueHistory = issueUrls.map((url) => {
      const history = data.snapshots
        .filter(
          (s) =>
            s.url === url && Date.parse(s.observedAt) <= Date.parse(issueAsOf),
        )
        .filter(
          (s, i, all) =>
            all.findIndex((other) => canonical(other) === canonical(s)) === i,
        )
        .sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
      const latest = history.at(-1);
      return {
        summary: {
          url,
          status: latest?.status ?? ("unknown" as const),
          observedAt: latest?.observedAt ?? null,
        },
        snapshots: history.map(({ status, observedAt }) => ({
          status,
          observedAt,
        })),
      };
    });
    const failureDates = failures
      .map((o) => o.cycleFinishedAt)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const evaluatedDates = observations
      .filter((o) => ["passed", "failed", "unverifiable"].includes(o.outcome))
      .map((o) => o.cycleFinishedAt)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const semantic = JSON.parse(key) as {
      roles: Record<string, string>;
      context: Record<string, string>;
      modalities?: Record<string, string>;
    };
    const titleSubject = data.subjects.get(
      semantic.roles.control ?? semantic.roles.invoking ?? "",
    )?.label;
    const summary: FindingSummary = {
      id,
      title: `${method.label}${titleSubject ? `: ${titleSubject}` : ""}`,
      methodId: method.id,
      affectedReleases: releaseIds.filter((r) =>
        currentFailures.some((o) => o.releaseId === r),
      ),
      experienceIds: unique(observations.flatMap((o) => o.experienceIds)),
      journeyIds: unique(observations.flatMap((o) => o.journeyIds)),
      currentExperienceIds: unique(
        currentFailures.flatMap((o) => o.experienceIds),
      ),
      currentJourneyIds: unique(currentFailures.flatMap((o) => o.journeyIds)),
      failureObservationCount: currentFailures.length,
      firstFailureCycleFinishedAt: failureDates[0]!,
      lastFailureCycleFinishedAt: failureDates.at(-1)!,
      lastEvaluatedCycleFinishedAt: evaluatedDates.at(-1)!,
      issues: issueHistory.map((i) => i.summary),
      detailHref: `findings/${id}.json`,
    };
    const history: Verification[] = cycles.flatMap((cycle) =>
      releaseIds.map((releaseId) => {
        const results = emptyResults();
        for (const item of verifications.get(key) ?? [])
          if (item.cycleId === cycle.id && item.releaseId === releaseId)
            results[item.outcome].push(item.ref);
        for (const result of Object.values(results)) result.sort(byId);
        return { cycleId: cycle.id, releaseId, results };
      }),
    );
    const traceIds = unique([
      ...observations.flatMap((o) => o.pathIds),
      ...history.flatMap((h) =>
        Object.values(h.results).flatMap((refs) =>
          refs.flatMap((r) => r.pathIds),
        ),
      ),
    ]);
    const reproductionPaths = unique(failures.flatMap((o) => o.pathIds)).map(
      (pathId) => {
        const associated = failures.filter((o) => o.pathIds.includes(pathId));
        return {
          pathId,
          observationIds: associated.map((o) => o.id).sort(),
          current: associated.some((o) => o.cycleId === selected.id),
        };
      },
    );
    details[id] = {
      schemaVersion: 1,
      publicationRevision: "",
      cycleId: selected.id,
      summary,
      semanticSubject: {
        correlationVersion: 1,
        candidateKey: key,
        roles: semantic.roles,
        context: semantic.context,
        actualModalities: semantic.modalities ?? {},
        sourceRefs: unique(Object.values(semantic.roles)).map((id) =>
          data.subjects.get(id)!,
        ),
      },
      expectedBehavior: method.expectedBehavior,
      observations,
      paths: traceIds.map((id) => paths.get(id)!),
      reproductionPaths,
      verification: history.filter((h) => h.cycleId === selected.id),
      history,
      issues: issueHistory,
    };
    summaries.push(summary);
  }
  summaries.sort(
    (a, b) =>
      Number(b.failureObservationCount > 0) -
        Number(a.failureObservationCount > 0) || byId(a, b),
  );

  return { details, summaries };
}
