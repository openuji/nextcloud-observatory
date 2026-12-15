import type {
  FindingIssueDetail,
  IssueAssociation,
  IssueSnapshot,
  IssueStatus,
} from "../types.js";

/**
 * Select linked external issues and their status snapshots as of issueAsOf.
 * Issue status is independent of evaluation results and never includes future snapshots.
 */
export function selectIssues(
  findingSlug: string,
  issues: readonly IssueAssociation[] = [],
  issueSnapshots: readonly IssueSnapshot[] = [],
  issueAsOf: string,
): FindingIssueDetail[] {
  const cutoffMs = Date.parse(issueAsOf);
  if (Number.isNaN(cutoffMs)) {
    throw new Error(`Invalid issueAsOf timestamp: ${issueAsOf}`);
  }

  const seenByUrl = new Map<string, Map<string, IssueStatus>>();
  for (const snapshot of issueSnapshots) {
    if (Number.isNaN(Date.parse(snapshot.observedAt))) {
      throw new Error(
        `Invalid issue snapshot timestamp: ${snapshot.observedAt}`,
      );
    }
    const byTime = seenByUrl.get(snapshot.url) ?? new Map<string, IssueStatus>();
    const previous = byTime.get(snapshot.observedAt);
    if (previous && previous !== snapshot.status) {
      throw new Error(
        `Conflicting issue snapshot for ${snapshot.url} at ${snapshot.observedAt}`,
      );
    }
    byTime.set(snapshot.observedAt, snapshot.status);
    seenByUrl.set(snapshot.url, byTime);
  }

  const urls = [
    ...new Set(
      issues
        .filter((issue) => issue.findingSlug === findingSlug)
        .map((issue) => issue.url),
    ),
  ].sort((a, b) => a.localeCompare(b, "en"));

  return urls.map((url) => {
    const byTime = seenByUrl.get(url);
    const snapshots = byTime
      ? [...byTime.entries()]
          .filter(([observedAt]) => Date.parse(observedAt) <= cutoffMs)
          .sort(([a], [b]) => Date.parse(a) - Date.parse(b))
          .map(([observedAt, status]) => ({ status, observedAt }))
      : [];

    const latest = snapshots.at(-1);
    return {
      url,
      status: latest?.status ?? "unknown",
      observedAt: latest?.observedAt ?? null,
      snapshots,
    };
  });
}
