import { canonical, digest, byId } from "./canonical.js";
import { prepare } from "./normalize.js";
import { collectEvidence } from "./observations.js";
import { buildFindings } from "./findings.js";
import { buildExperiences } from "./experiences.js";
import { selectionSchema } from "./schema.js";
import type { Cycle, GenerationInputs, ReportSelection } from "./schema.js";
import type { ReportDataset } from "./types.js";

const timeOrder = (a: Cycle, b: Cycle) =>
  Date.parse(a.finishedAt!) - Date.parse(b.finishedAt!) || byId(a, b);

/** No filesystem, network, clock, random IDs, or mutation of caller-owned inputs. */
export function generate(
  inputs: GenerationInputs,
  requested: ReportSelection,
): ReportDataset {
  const data = prepare(inputs);
  const selection = selectionSchema.parse(requested);
  const issueAsOf = selection.issueAsOf ?? selection.asOf;
  if (Date.parse(issueAsOf) > Date.parse(selection.asOf))
    throw new Error("Issue as-of cannot be later than report as-of");
  if (selection.productId !== data.evaluations.productId)
    throw new Error("Selected product does not match input");
  const availableCycles = data.evaluations.cycles
    .filter(
      (c) =>
        c.productId === selection.productId &&
        c.population === selection.population &&
        canonical(c.scope) === canonical(selection.scope) &&
        c.finishedAt &&
        Date.parse(c.finishedAt) <= Date.parse(selection.asOf),
    )
    .sort(timeOrder);
  const selected = selection.cycleId
    ? availableCycles.find((c) => c.id === selection.cycleId)
    : availableCycles.at(-1);
  if (!selected)
    throw new Error(
      "No completed cycle in the selected scope at or before as-of",
    );
  const cycles = availableCycles.slice(
    0,
    availableCycles.indexOf(selected) + 1,
  );
  const releaseIds = data.evaluations.releases.map((r) => r.id);
  const evidence = collectEvidence(data, cycles, selection);
  const { diagnostics } = evidence;
  const findings = buildFindings(
    data,
    evidence,
    cycles,
    selected,
    releaseIds,
    issueAsOf,
  );
  const { details, summaries } = findings;
  const experienceRows = buildExperiences(
    data,
    evidence,
    selected,
    releaseIds,
    findings,
  );
  const incomplete =
    experienceRows.some((e) =>
      Object.values(e.releases).some((c) => c.availability !== "evaluated"),
    ) ||
    diagnostics.some((d) =>
      [
        "uncorrelated-failure",
        "invalid-result",
        "unattributed-observation",
      ].includes(d.code),
    );
  diagnostics.sort((a, b) => canonical(a).localeCompare(canonical(b), "en"));
  const envelope = {
    schemaVersion: 1 as const,
    publicationRevision: "",
    cycleId: selected.id,
  };
  const dataset: ReportDataset = {
    manifest: {
      ...envelope,
      productId: selection.productId,
      synthetic: data.evaluations.synthetic,
      population: selection.population,
      scope: selection.scope,
      releaseIds,
      cycleFinishedAt: selected.finishedAt!,
      asOf: selection.asOf,
      issueAsOf,
      revisions: {
        source: data.evaluations.sourceRevision,
        mapping: data.experiences.revision,
        issues: data.issues.revision,
        correlation: 1,
        methods: data.evaluations.methods.map((m) => ({
          id: m.id,
          version: m.version,
        })),
      },
      paths: {
        experiences: "experiences.json",
        findings: "findings/index.json",
      },
      incomplete,
      diagnostics,
    },
    experiences: { ...envelope, releaseIds, experiences: experienceRows },
    findings: { ...envelope, incomplete, findings: summaries },
    details,
    evidence: [],
  };
  const usedEvidence = new Set<string>();
  const missingEvidence = new Set<string>();
  const assets = new Set(
    data.evaluations.evidenceAssets.map((asset) => asset.href),
  );
  const inspectEvidence = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (
      "availability" in value &&
      value.availability === "available" &&
      "href" in value
    ) {
      const href = String(value.href);
      if (assets.has(href)) usedEvidence.add(href);
      else {
        missingEvidence.add(href);
        for (const key of Object.keys(value))
          delete (value as Record<string, unknown>)[key];
        Object.assign(value, {
          availability: "unavailable",
          reason: `Evidence asset was not supplied: ${href}`,
        });
      }
    }
    for (const item of Object.values(value)) inspectEvidence(item);
  };
  inspectEvidence(dataset);
  for (const href of [...missingEvidence].sort())
    diagnostics.push({
      code: "evidence-unavailable",
      message: `Evidence asset was not supplied: ${href}`,
    });
  diagnostics.sort((a, b) => canonical(a).localeCompare(canonical(b), "en"));
  dataset.evidence = data.evaluations.evidenceAssets
    .filter((asset) => usedEvidence.has(asset.href))
    .sort((a, b) => a.href.localeCompare(b.href, "en"));
  const revision = `r-${digest(dataset)}`;
  dataset.manifest.publicationRevision = revision;
  dataset.experiences.publicationRevision = revision;
  dataset.findings.publicationRevision = revision;
  for (const detail of Object.values(details))
    detail.publicationRevision = revision;
  return dataset;
}
