import type { Evaluation, Evidence, Round } from "../evidence.js";

const { compare: compareNaturally } = new Intl.Collator("en", { numeric: true });

function compareRounds(left: Round, right: Round): number {
  return Date.parse(left.finishedAt) - Date.parse(right.finishedAt) || compareNaturally(left.id, right.id);
}

/** Evaluations from oldest to newest round, whatever order the evidence was supplied in. */
export function chronological(evidence: Evidence): Evaluation[] {
  return [...evidence].sort(
    (left, right) =>
      compareRounds(left.round, right.round) || compareNaturally(left.release, right.release),
  );
}

export function latestRound(evidence: Evidence): Round {
  return evidence
    .map(({ round }) => round)
    .reduce((latest, round) => (compareRounds(round, latest) > 0 ? round : latest), evidence[0].round);
}

/** Every release any round knows about, so one missing from the latest round stays visible. */
export function knownReleases(evidence: Evidence): string[] {
  return [...new Set(evidence.map(({ release }) => release))].sort(compareNaturally);
}

/** The release's evaluation in the latest round, or `undefined` if that round has no evidence for it. */
export function latestEvaluation(evidence: Evidence, release: string): Evaluation | undefined {
  const { id } = latestRound(evidence);
  return evidence.find((evaluation) => evaluation.round.id === id && evaluation.release === release);
}
