import { generateExperiences } from "./views/experiences.js";
import { generateFindingDetails } from "./views/finding.js";
import { generateFindings } from "./views/findings.js";
import type {
  ExperiencesView,
  Experience,
  FindingDetailsView,
  FindingsView,
  RawEvaluationData,
  ReportSelection,
} from "./types.js";

export function generate(
  raw: RawEvaluationData,
  experiences: readonly Experience[],
  report: ReportSelection,
): {
  experiences: ExperiencesView;
  findings: FindingsView;
  finding: FindingDetailsView;
} {
  return {
    experiences: generateExperiences(raw, experiences, report),
    findings: generateFindings(raw, experiences, report),
    finding: generateFindingDetails(raw, experiences, report),
  };
}
