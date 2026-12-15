import {
  normalizeEvaluation,
  resolveExperienceMembership,
} from "./normalize.js";
import { selectEvaluation } from "./selection.js";
import { buildExecutionView } from "./execution-view.js";
import { resolveObservations } from "./observations.js";
import {
  actualVerifications,
  plannedVerificationGaps,
} from "./verification.js";
import {
  identifyFindings,
  projectFindingSummaries,
  projectFindingDetails,
} from "./findings.js";
import {
  experienceFindingMemberships,
  experienceAvailability,
  experienceJourneys,
  projectExperiences,
} from "./experiences.js";
import { validateIssueInputs, issuesAsOf } from "./issues.js";
import { assembleDataset, finalizeDataset } from "./dataset.js";
import type { GenerationInputs, ReportSelection } from "./schema.js";
import type { ReportDataset } from "./types.js";

/** No filesystem, network, clock, random IDs, or mutation of caller-owned inputs. */
export function generate(
  inputs: GenerationInputs,
  requested: ReportSelection,
): ReportDataset {
  const { evaluations, subjects, aliasKeys } = normalizeEvaluation(
    inputs.evaluations,
  );
  const membership = resolveExperienceMembership(inputs.experiences, subjects);
  const selection = selectEvaluation(evaluations, requested);
  const issues = validateIssueInputs(
    inputs.issues,
    inputs.snapshots,
    evaluations.synthetic,
  );
  const facts = buildExecutionView(selection);
  const provenance = { operations: facts.operations, paths: facts.paths };
  const attribution = { experienceIds: membership.experienceIds };
  const executionPlan = { plans: facts.plans, executions: facts.executions };

  const { observations, diagnostics: observationDiagnostics } =
    resolveObservations(facts.executions, provenance, attribution, selection);
  const actualResults = actualVerifications(observations, facts.checks);
  const { gaps, diagnostics: gapDiagnostics } = plannedVerificationGaps(
    executionPlan,
    observations,
    {
      ...provenance,
      operationsByExecutionPlan: facts.operationsByExecutionPlan,
    },
    attribution,
    selection.productId,
  );
  const diagnostics = [...observationDiagnostics, ...gapDiagnostics];

  const findings = identifyFindings(observations, aliasKeys);
  const currentObservations = observations.filter(
    ({ record }) => record.evaluationRoundId === selection.current.id,
  );
  const memberships = experienceFindingMemberships(
    currentObservations,
    findings.identities,
  );
  const axes = {
    catalogue: membership.catalogue.experiences,
    releaseIds: selection.releaseIds,
  };
  const availability = experienceAvailability(
    { current: facts.current, observations: currentObservations, diagnostics },
    axes,
    attribution,
  );
  const journeys = experienceJourneys(facts.current, attribution);
  const matrix = projectExperiences(axes, {
    findings: memberships,
    availability,
    journeys,
  });

  const issueHistory = issuesAsOf(
    issues.associations,
    issues.snapshots,
    selection.issueAsOf,
  );
  const definitions = { subjects: subjects.subjects };
  const summaries = projectFindingSummaries(
    findings.groups,
    selection,
    issueHistory,
    definitions,
  );
  const details = projectFindingDetails(
    findings.groups,
    summaries,
    {
      verifications: [...actualResults, ...gaps],
      paths: facts.paths,
      issues: issueHistory,
    },
    selection,
    definitions,
  );
  const dataset = assembleDataset(
    {
      synthetic: evaluations.synthetic,
      sourceRevision: evaluations.sourceRevision,
      mappingRevision: membership.catalogue.revision,
      issueRevision: issues.associations.revision,
    },
    selection,
    { experiences: matrix, summaries, details },
    diagnostics,
  );
  return finalizeDataset(dataset, evaluations.evidenceAssets);
}
