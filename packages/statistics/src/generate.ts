import { generateExperiences } from "./views/experiences.js";
import { generateFindingDetails } from "./views/finding.js";
import { generateFindings } from "./views/findings.js";
import type {
  ExperiencesView,
  FindingDetailsView,
  FindingsView,
  RawEvaluationData,
  ReportSelection,
} from "./types.js";

export function generate(
  raw: RawEvaluationData,
  report: ReportSelection,
): {
  experiences: ExperiencesView;
  findings: FindingsView;
  finding: FindingDetailsView;
} {
  return {
    experiences: generateExperiences(raw, report),
    findings: generateFindings(raw, report),
    finding: generateFindingDetails(raw, report),
  };
}
