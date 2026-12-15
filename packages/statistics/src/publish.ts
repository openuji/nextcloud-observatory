import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
  access,
  readdir,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { canonical, unique } from "./canonical.js";
import type { ReportDataset, Evidence } from "./types.js";

function safePath(path: string): void {
  if (
    !path ||
    path.includes("\\") ||
    path.startsWith("/") ||
    path.split("/").some((part) => part === ".." || part === "." || !part) ||
    /^[a-z]+:/i.test(path)
  )
    throw new Error(`Unsafe dataset path: ${path}`);
}

/** Validate cross-projection integrity before touching the destination. */
export function validateDataset(dataset: ReportDataset): void {
  const { manifest, findings, experiences, details } = dataset;
  if (manifest.schemaVersion !== 1 || !manifest.publicationRevision)
    throw new Error("Invalid manifest");
  for (const envelope of [findings, experiences, ...Object.values(details)]) {
    if (
      envelope.schemaVersion !== manifest.schemaVersion ||
      envelope.publicationRevision !== manifest.publicationRevision ||
      envelope.cycleId !== manifest.cycleId
    )
      throw new Error("Mixed dataset revisions");
  }
  if (
    manifest.paths.experiences !== "experiences.json" ||
    manifest.paths.findings !== "findings/index.json"
  )
    throw new Error("Invalid manifest paths");
  if (canonical(experiences.releaseIds) !== canonical(manifest.releaseIds))
    throw new Error("Release columns disagree");
  const findingIds = findings.findings.map((s) => s.id);
  if (
    unique(findingIds).length !== findingIds.length ||
    canonical(Object.keys(details).sort()) !== canonical([...findingIds].sort())
  )
    throw new Error("Finding catalogue mismatch");
  const assets = new Map<string, string>();
  for (const asset of dataset.evidence) {
    safePath(asset.href);
    if (!asset.href.startsWith("evidence/"))
      throw new Error("Evidence must be under evidence/");
    if (assets.has(asset.href) && assets.get(asset.href) !== asset.content)
      throw new Error("Conflicting evidence asset");
    assets.set(asset.href, asset.content);
  }
  const inspectEvidence = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("availability" in value && value.availability === "available") {
      const evidence = value as Evidence & { availability: "available" };
      safePath(evidence.href);
      if (!assets.has(evidence.href))
        throw new Error(`Unresolved evidence: ${evidence.href}`);
    }
    for (const item of Object.values(value)) inspectEvidence(item);
  };
  inspectEvidence(dataset);
  for (const summary of findings.findings) {
    if (
      !/^[A-Za-z0-9_-]+$/.test(summary.id) ||
      summary.detailHref !== `findings/${summary.id}.json`
    )
      throw new Error("Unsafe finding ID or detail path");
    const detail = details[summary.id]!;
    if (canonical(detail.summary) !== canonical(summary))
      throw new Error("List/detail summaries differ");
    const obsIds = detail.observations.map((o) => o.id);
    if (unique(obsIds).length !== obsIds.length)
      throw new Error("Duplicate observation");
    const pathIds = new Set(detail.paths.map((p) => p.id));
    const operationIds = new Set(
      detail.paths.flatMap((p) => p.operations.map((o) => o.id)),
    );
    for (const obs of detail.observations) {
      if (
        obs.pathIds.some((id) => !pathIds.has(id)) ||
        [
          ...obs.operationIds,
          obs.atOperationId,
          ...obs.targetOperationIds,
          ...Object.values(obs.roleOperationIds),
        ].some((id) => !operationIds.has(id))
      )
        throw new Error("Unresolved observation provenance");
    }
    for (const trace of detail.reproductionPaths) {
      if (
        !pathIds.has(trace.pathId) ||
        trace.observationIds.some(
          (id) =>
            !detail.observations.some(
              (o) =>
                o.id === id &&
                o.outcome === "failed" &&
                o.pathIds.includes(trace.pathId),
            ),
        )
      )
        throw new Error("Invalid reproduction path");
    }
    for (const verification of [...detail.verification, ...detail.history])
      for (const refs of Object.values(verification.results)) {
        if (unique(refs.map((r) => r.id)).length !== refs.length)
          throw new Error("Duplicate verification reference");
        for (const ref of refs)
          if (
            (ref.observationId && !obsIds.includes(ref.observationId)) ||
            ref.pathIds.some((id) => !pathIds.has(id)) ||
            ref.operationIds.some((id) => !operationIds.has(id))
          )
            throw new Error("Unresolved verification reference");
      }
    const currentFailures = detail.observations.filter(
      (o) => o.cycleId === manifest.cycleId && o.outcome === "failed",
    );
    if (summary.failureObservationCount !== currentFailures.length)
      throw new Error("Failure count mismatch");
    if (
      canonical(summary.affectedReleases) !==
      canonical(
        manifest.releaseIds.filter((r) =>
          currentFailures.some((o) => o.releaseId === r),
        ),
      )
    )
      throw new Error("Affected releases mismatch");
  }
  for (const row of experiences.experiences) {
    if (
      row.journeyCount !== unique(row.journeyIds).length ||
      row.journeyIds.length !== row.journeyCount
    )
      throw new Error("Journey count mismatch");
    if (
      canonical(Object.keys(row.releases).sort()) !==
      canonical([...manifest.releaseIds].sort())
    )
      throw new Error("Experience release columns disagree");
    for (const [releaseId, cell] of Object.entries(row.releases)) {
      if (
        unique(cell.findingIds).length !== cell.findingIds.length ||
        cell.findingIds.some((id) => !findingIds.includes(id))
      )
        throw new Error("Unresolved or duplicate matrix finding");
      if (
        cell.availability === "not-evaluated"
          ? cell.findingCount !== null || cell.findingIds.length !== 0
          : cell.findingCount !== cell.findingIds.length
      )
        throw new Error("Matrix count mismatch");
      for (const id of cell.findingIds)
        if (
          !details[id]!.observations.some(
            (o) =>
              o.cycleId === manifest.cycleId &&
              o.releaseId === releaseId &&
              o.outcome === "failed" &&
              o.experienceIds.includes(row.experienceId),
          )
        )
          throw new Error("Matrix membership mismatch");
    }
  }
}

/** Local, single-writer MVP: stage a complete dataset; replace it with rollback. */
export async function publish(
  dataset: ReportDataset,
  options: { outDir: string },
): Promise<void> {
  validateDataset(dataset);
  const destination = resolve(options.outDir);
  if (destination === dirname(destination))
    throw new Error("Output must be a dataset directory");
  await mkdir(dirname(destination), { recursive: true });
  const stage = await mkdtemp(join(dirname(destination), ".stats-stage-"));
  const backup = join(stage, "previous");
  const snapshot = join(stage, "dataset");
  let backedUp = false;
  try {
    await mkdir(join(snapshot, "findings"), { recursive: true });
    const files = new Map<string, string>([
      ["experiences.json", canonical(dataset.experiences) + "\n"],
      ["findings/index.json", canonical(dataset.findings) + "\n"],
      ...Object.entries(dataset.details).map(
        ([id, detail]): [string, string] => [
          `findings/${id}.json`,
          canonical(detail) + "\n",
        ],
      ),
      ...dataset.evidence.map(
        (asset) => [asset.href, asset.content] as [string, string],
      ),
    ]);
    // The manifest is written last, after all referenced records and evidence exist.
    files.set("index.json", canonical(dataset.manifest) + "\n");
    for (const [path, content] of files) {
      const target = join(snapshot, path);
      if (relative(snapshot, target).startsWith(`..${sep}`))
        throw new Error("Output escapes staging directory");
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    for (const [path, content] of files)
      if ((await readFile(join(snapshot, path), "utf8")) !== content)
        throw new Error(`Staged write mismatch: ${path}`);
    let exists = false;
    try {
      await access(destination);
      exists = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (exists) {
      if ((await readdir(destination)).length) {
        const previous = JSON.parse(
          await readFile(join(destination, "index.json"), "utf8"),
        ) as ReportDataset["manifest"];
        if (
          previous.schemaVersion !== 1 ||
          previous.paths?.experiences !== "experiences.json" ||
          previous.paths?.findings !== "findings/index.json"
        )
          throw new Error("Destination is not a reporting dataset");
      }
      await rename(destination, backup);
      backedUp = true;
    }
    try {
      await rename(snapshot, destination);
    } catch (error) {
      if (backedUp) {
        await rename(backup, destination);
        backedUp = false;
      }
      throw error;
    }
  } finally {
    // If rollback itself failed, leave the prior dataset in staging for recovery.
    if (
      !backedUp ||
      (await access(destination).then(
        () => true,
        () => false,
      ))
    )
      await rm(stage, { recursive: true, force: true });
  }
}
