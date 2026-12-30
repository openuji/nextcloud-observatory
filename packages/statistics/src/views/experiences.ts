import type { Experience } from "../authored.js";
import type { Evidence, Round } from "../evidence.js";
import { checkResults, gapsIn, isFailed, type CheckResult, type Gap } from "../helpers/check-results.js";
import { concerns } from "../helpers/experience-membership.js";
import { findingSlug } from "../helpers/findings.js";
import { knownReleases, latestEvaluation, latestRound } from "../helpers/rounds.js";

/** Only coverage with results carries findings, so missing evidence cannot be read as zero findings. */
export type Coverage =
  | Readonly<{ coverage: "evaluated"; findings: readonly string[] }>
  | Readonly<{ coverage: "partial"; findings: readonly string[]; gaps: readonly Gap[] }>
  | Readonly<{ coverage: "not-evaluated"; gaps: readonly Gap[] }>
  | Readonly<{ coverage: "not-planned" }>
  | Readonly<{ coverage: "no-evidence" }>;

export type ExperienceCell = Readonly<{ release: string }> & Coverage;

export type ExperiencesView = Readonly<{
  round: Round;
  releases: readonly string[];
  experiences: readonly Readonly<{ id: string; label: string; cells: readonly ExperienceCell[] }>[];
}>;

/** Every experience by every known release, as of the latest round. */
export function generateExperiences(
  evidence: Evidence,
  experiences: readonly Experience[],
): ExperiencesView {
  const releases = knownReleases(evidence);
  return {
    round: latestRound(evidence),
    releases,
    experiences: experiences.map((experience) => ({
      id: experience.id,
      label: experience.label,
      cells: releases.map((release) => ({ release, ...coverageIn(evidence, release, experience) })),
    })),
  };
}

function coverageIn(evidence: Evidence, release: string, experience: Experience): Coverage {
  const evaluation = latestEvaluation(evidence, release);
  if (!evaluation) return { coverage: "no-evidence" };
  return coverageOf(checkResults(evaluation).filter(({ check }) => concerns(check, experience)));
}

function coverageOf(results: readonly CheckResult[]): Coverage {
  if (results.length === 0) return { coverage: "not-planned" };
  const gaps = gapsIn(results);
  if (gaps.length === results.length) return { coverage: "not-evaluated", gaps };
  const findings = [...new Set(results.filter(isFailed).map(findingSlug))];
  return gaps.length === 0
    ? { coverage: "evaluated", findings }
    : { coverage: "partial", findings, gaps };
}
