import { normalizeEvaluation, resolveExperienceMembership } from "./normalize.js";
import { selectEvaluation, selectedFacts } from "./selection.js";
import { resolveObservations } from "./observations.js";
import { actualVerifications, plannedVerificationGaps } from "./verification.js";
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
  const { evaluations, methods, subjects, aliasKeys } = normalizeEvaluation(
    inputs.evaluations,
  );
  const membership = resolveExperienceMembership(inputs.experiences, subjects);
  const selection = selectEvaluation(evaluations, requested);
  const issues = validateIssueInputs(
    inputs.issues, inputs.snapshots, evaluations.synthetic,
  );
  const facts = selectedFacts(selection);
  const provenance = { operations: facts.operations, paths: facts.paths };

  const { observations, diagnostics: observationDiagnostics } = resolveObservations(
    facts.executions, provenance, methods, membership.experienceIds, selection,
  );
  const actualResults = actualVerifications(observations, facts.checks);
  const { gaps, diagnostics: gapDiagnostics } = plannedVerificationGaps(
    facts.plans, facts.executions, observations,
    { ...provenance, operationsByExecutionPlan: facts.operationsByExecutionPlan },
    methods, membership.experienceIds, selection.productId,
  );
  const diagnostics = [...observationDiagnostics, ...gapDiagnostics];

  const findings = identifyFindings(observations, aliasKeys);
  const currentObservations = observations.filter(
    ({ record }) => record.cycleId === selection.current.id,
  );
  const memberships = experienceFindingMemberships(
    currentObservations, findings.identities,
  );
  const availability = experienceAvailability(
    facts.current, currentObservations, diagnostics,
    membership, methods, selection.releaseIds,
  );
  const journeys = experienceJourneys(
    facts.current.operations, facts.current.slots, methods, membership.experienceIds,
  );
  const matrix = projectExperiences(
    membership.catalogue.experiences, selection.releaseIds,
    memberships, availability, journeys,
  );

  const issueHistory = issuesAsOf(
    issues.associations, issues.snapshots, selection.issueAsOf,
  );
  const definitions = { methods, subjects: subjects.subjects };
  const summaries = projectFindingSummaries(
    findings.groups, selection, issueHistory, definitions,
  );
  const details = projectFindingDetails(
    findings.groups, summaries, [...actualResults, ...gaps],
    facts.paths, issueHistory, selection, definitions,
  );
  const dataset = assembleDataset(
    {
      synthetic: evaluations.synthetic,
      sourceRevision: evaluations.sourceRevision,
      mappingRevision: membership.catalogue.revision,
      issueRevision: issues.associations.revision,
      methods: evaluations.methods,
    },
    selection, diagnostics, matrix, summaries, details,
  );
  return finalizeDataset(dataset, evaluations.evidenceAssets);
}
