import type {
  EvaluationRound,
  RawEvaluationData,
  ReportSelection,
  Scope,
} from "../types.js";

export const DEFAULT_SCOPE: Scope = {
  platform: "desktop",
  touchpoint: "web",
  browser: "chromium",
  device: "desktop",
};

export interface SelectedRounds {
  readonly productId: string;
  readonly population: "release" | "pr";
  readonly scope: Scope;
  readonly asOf: string;
  readonly issueAsOf: string;
  readonly current: EvaluationRound;
  readonly rounds: readonly EvaluationRound[];
  readonly releaseIds: readonly string[];
}

function parseTimestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid ${label} timestamp: ${value}`);
  }
  return parsed;
}

function sameScope(a: Scope, b: Scope): boolean {
  return (
    a.platform === b.platform &&
    a.touchpoint === b.touchpoint &&
    a.browser === b.browser &&
    a.device === b.device
  );
}

function uniqueReleaseIds(raw: RawEvaluationData): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const release of raw.releases) {
    if (seen.has(release.id)) {
      throw new Error(`Duplicate release ID: ${release.id}`);
    }
    seen.add(release.id);
    ids.push(release.id);
  }
  if (ids.length === 0) {
    throw new Error("Input must declare at least one release");
  }
  return ids;
}

function finishedTimestampMs(round: EvaluationRound): number | undefined {
  const startedMs = parseTimestamp(
    round.startedAt,
    `round ${round.id} startedAt`,
  );
  if (!round.finishedAt) return undefined;

  const finishedMs = parseTimestamp(
    round.finishedAt,
    `round ${round.id} finishedAt`,
  );
  if (finishedMs < startedMs) {
    throw new Error(`Evaluation round ends before it starts: ${round.id}`);
  }
  return finishedMs;
}

function collectEligibleRounds(
  rounds: readonly EvaluationRound[],
  criteria: {
    productId: string;
    population: "release" | "pr";
    scope: Scope;
    asOfMs: number;
  },
): EvaluationRound[] {
  const seenRounds = new Set<string>();
  const eligible: EvaluationRound[] = [];

  for (const round of rounds) {
    if (seenRounds.has(round.id)) {
      throw new Error(`Duplicate evaluation round ID: ${round.id}`);
    }
    seenRounds.add(round.id);

    const finishedMs = finishedTimestampMs(round);
    if (finishedMs === undefined || finishedMs > criteria.asOfMs) continue;

    if (
      round.productId === criteria.productId &&
      round.population === criteria.population &&
      sameScope(round.scope, criteria.scope)
    ) {
      eligible.push(round);
    }
  }

  return eligible.sort(
    (a, b) =>
      Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!) ||
      a.id.localeCompare(b.id, "en"),
  );
}

/**
 * Select the requested completed evaluation round and matching history up to it.
 * Never reads the wall clock and never includes future rounds beyond asOf.
 */
export function selectEvaluationRounds(
  raw: RawEvaluationData,
  report: ReportSelection,
): SelectedRounds {
  const population = report.population ?? "release";
  const scope = report.scope ?? DEFAULT_SCOPE;
  const asOfMs = parseTimestamp(report.asOf, "asOf");
  const issueAsOf = report.issueAsOf ?? report.asOf;
  const issueAsOfMs = parseTimestamp(issueAsOf, "issueAsOf");

  if (issueAsOfMs > asOfMs) {
    throw new Error("Issue as-of cannot be later than report as-of");
  }
  if (report.productId !== raw.productId) {
    throw new Error(
      `Selected product "${report.productId}" does not match input product "${raw.productId}"`,
    );
  }

  const releaseIds = uniqueReleaseIds(raw);
  const eligible = collectEligibleRounds(raw.evaluationRounds, {
    productId: report.productId,
    population,
    scope,
    asOfMs,
  });

  const currentIndex = report.evaluationRoundId
    ? eligible.findIndex((round) => round.id === report.evaluationRoundId)
    : eligible.length - 1;

  if (currentIndex < 0) {
    throw new Error(
      "No completed evaluation round found in the selected scope at or before as-of",
    );
  }

  return {
    productId: report.productId,
    population,
    scope,
    asOf: report.asOf,
    issueAsOf,
    current: eligible[currentIndex]!,
    rounds: eligible.slice(0, currentIndex + 1),
    releaseIds,
  };
}
