import { canonical, unique } from "./canonical.js";
import { issuesSchema, snapshotsSchema } from "./schema.js";
import type { IssueAssociations, IssueSnapshots } from "./schema.js";
import type { FindingDetail } from "./types.js";

function validateIssueSnapshots(
  snapshots: Readonly<IssueSnapshots>,
  synthetic: boolean,
): void {
  const byUrl = new Map<string, Map<string, string>>();
  for (const snapshot of snapshots) {
    if (snapshot.synthetic !== synthetic)
      throw new Error("Cannot mix synthetic and real issue snapshots");
    const times = byUrl.get(snapshot.url) ?? new Map<string, string>();
    if (
      times.has(snapshot.observedAt) &&
      times.get(snapshot.observedAt) !== snapshot.status
    )
      throw new Error(`Conflicting issue snapshot: ${snapshot.url}`);
    times.set(snapshot.observedAt, snapshot.status);
    byUrl.set(snapshot.url, times);
  }
}

export function validateIssueInputs(
  rawAssociations: Readonly<IssueAssociations>,
  rawSnapshots: Readonly<IssueSnapshots>,
  synthetic: boolean,
) {
  const associations = issuesSchema.parse(rawAssociations);
  const snapshots = snapshotsSchema.parse(rawSnapshots);
  validateIssueSnapshots(snapshots, synthetic);
  return { associations, snapshots };
}

export function issuesAsOf(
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

export type IssueHistory = ReadonlyMap<string, FindingDetail["issues"]>;
