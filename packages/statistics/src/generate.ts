import { prepare } from "./normalize.js";
import { selectEvaluation } from "./selection.js";
import { collectEvidence } from "./observations.js";
import { buildFindings } from "./findings.js";
import { buildExperiences } from "./experiences.js";
import { assembleDataset, finalizeDataset } from "./dataset.js";
import type { GenerationInputs, ReportSelection } from "./schema.js";
import type { ReportDataset } from "./types.js";

/** No filesystem, network, clock, random IDs, or mutation of caller-owned inputs. */
export function generate(
  inputs: GenerationInputs,
  requested: ReportSelection,
): ReportDataset {
  const data = prepare(inputs);
  const selection = selectEvaluation(data, requested);
  const evidence = collectEvidence(data, selection.cycles, selection);
  const findings = buildFindings(data, evidence, selection);
  const experiences = buildExperiences(data, evidence, selection, findings);
  const dataset = assembleDataset(
    data,
    selection,
    evidence,
    findings,
    experiences,
  );
  return finalizeDataset(dataset, data.evaluations.evidenceAssets);
}
