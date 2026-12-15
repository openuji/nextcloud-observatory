import { canonical, digest, unique } from "./canonical.js";
import { incompleteDiagnosticCodes } from "./observations.js";
import type { SelectedEvaluation } from "./selection.js";
import type { Method } from "./schema.js";
import type {
  Diagnostic,
  Evidence,
  ExperienceRow,
  FindingDetail,
  FindingSummary,
  ReportDataset,
} from "./types.js";

const diagnosticOrder = (a: Diagnostic, b: Diagnostic) =>
  canonical(a).localeCompare(canonical(b), "en");

interface PublishedProjections {
  readonly experiences: readonly ExperienceRow[];
  readonly summaries: readonly FindingSummary[];
  readonly details: Readonly<Record<string, FindingDetail>>;
}

export function assembleDataset(
  metadata: {
    readonly synthetic: boolean;
    readonly sourceRevision: string;
    readonly mappingRevision: string;
    readonly issueRevision: string;
    readonly methods: readonly Pick<Method, "id" | "version">[];
  },
  selection: SelectedEvaluation,
  { experiences, summaries, details }: PublishedProjections,
  diagnostics: readonly Diagnostic[],
): ReportDataset {
  const incomplete =
    experiences.some((experience) =>
      Object.values(experience.releases).some(
        (cell) => cell.availability !== "evaluated",
      ),
    ) ||
    diagnostics.some((diagnostic) =>
      incompleteDiagnosticCodes.has(diagnostic.code),
    );
  const envelope = {
    schemaVersion: 1 as const,
    publicationRevision: "",
    cycleId: selection.current.id,
  };
  return {
    manifest: {
      ...envelope,
      productId: selection.productId,
      synthetic: metadata.synthetic,
      population: selection.population,
      scope: selection.scope,
      releaseIds: selection.releaseIds,
      cycleFinishedAt: selection.current.finishedAt!,
      asOf: selection.asOf,
      issueAsOf: selection.issueAsOf,
      revisions: {
        source: metadata.sourceRevision,
        mapping: metadata.mappingRevision,
        issues: metadata.issueRevision,
        correlation: 1,
        methods: metadata.methods.map(({ id, version }) => ({
          id,
          version,
        })),
      },
      paths: {
        experiences: "experiences.json",
        findings: "findings/index.json",
      },
      incomplete,
      diagnostics: [...diagnostics].sort(diagnosticOrder),
    },
    experiences: {
      ...envelope,
      releaseIds: selection.releaseIds,
      experiences: [...experiences],
    },
    findings: { ...envelope, incomplete, findings: [...summaries] },
    details: { ...details },
    evidence: [],
  };
}

/** Evidence arrays occur on observations and operations, including diagnostic copies. */
function evidenceReferences(value: unknown): Evidence[] {
  if (Array.isArray(value)) return value.flatMap(evidenceReferences);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([field, child]) =>
    field === "evidence" && Array.isArray(child)
      ? (child as Evidence[])
      : evidenceReferences(child),
  );
}

function resolveEvidenceReference(
  evidence: Evidence,
  assets: ReadonlySet<string>,
): Evidence {
  if (evidence.availability === "available" && !assets.has(evidence.href))
    return {
      availability: "unavailable",
      reason: `Evidence asset was not supplied: ${evidence.href}`,
    };
  return { ...evidence };
}

/** Copy the evidence-bearing tree; never delete properties from source objects. */
function resolveEvidenceTree(
  value: unknown,
  assets: ReadonlySet<string>,
): unknown {
  if (Array.isArray(value))
    return value.map((child) => resolveEvidenceTree(child, assets));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, child]) => [
      field,
      field === "evidence" && Array.isArray(child)
        ? (child as Evidence[]).map((evidence) =>
            resolveEvidenceReference(evidence, assets),
          )
        : resolveEvidenceTree(child, assets),
    ]),
  );
}

export function resolveDatasetEvidence(
  dataset: Readonly<ReportDataset>,
  assets: readonly ReportDataset["evidence"][number][],
): ReportDataset {
  const assetHrefs = new Set(assets.map((asset) => asset.href));
  // Supplied assets are not references; inspect the projections and diagnostics only.
  const references = evidenceReferences({ ...dataset, evidence: [] });
  const available = references.flatMap((evidence) =>
    evidence.availability === "available" ? [evidence.href] : [],
  );
  const used = new Set(available.filter((href) => assetHrefs.has(href)));
  const missing = unique(available.filter((href) => !assetHrefs.has(href)));
  const diagnostics = resolveEvidenceTree(
    dataset.manifest.diagnostics,
    assetHrefs,
  ) as Diagnostic[];
  const missingDiagnostics = missing.map((href) => ({
    code: "evidence-unavailable",
    message: `Evidence asset was not supplied: ${href}`,
  }));
  const details = Object.fromEntries(
    Object.entries(dataset.details).map(([id, detail]) => [
      id,
      {
        ...detail,
        observations: resolveEvidenceTree(
          detail.observations,
          assetHrefs,
        ) as typeof detail.observations,
        paths: resolveEvidenceTree(
          detail.paths,
          assetHrefs,
        ) as typeof detail.paths,
      },
    ]),
  );
  return {
    ...dataset,
    manifest: {
      ...dataset.manifest,
      diagnostics: [...diagnostics, ...missingDiagnostics].sort(
        diagnosticOrder,
      ),
    },
    details,
    evidence: assets
      .filter((asset) => used.has(asset.href))
      .sort((a, b) => a.href.localeCompare(b.href, "en")),
  };
}

export function finalizeDataset(
  dataset: Readonly<ReportDataset>,
  assets: readonly ReportDataset["evidence"][number][],
): ReportDataset {
  const resolved = resolveDatasetEvidence(dataset, assets);
  const publicationRevision = `r-${digest(resolved)}`;
  return {
    ...resolved,
    manifest: { ...resolved.manifest, publicationRevision },
    experiences: { ...resolved.experiences, publicationRevision },
    findings: { ...resolved.findings, publicationRevision },
    details: Object.fromEntries(
      Object.entries(resolved.details).map(([id, detail]) => [
        id,
        { ...detail, publicationRevision },
      ]),
    ),
  };
}
