import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
  access,
  readdir,
  lstat,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { observationOperationIds } from "./normalize.js";
import {
  focusFindingSubject,
  axeFindingSubject,
  findingSubjectKey,
} from "./correlation.js";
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
  if (
    manifest.schemaVersion !== 2 ||
    manifest.revisions.correlation !== 2 ||
    !manifest.publicationRevision
  )
    throw new Error("Invalid manifest");
  for (const envelope of [findings, experiences, ...Object.values(details)]) {
    if (
      envelope.schemaVersion !== manifest.schemaVersion ||
      envelope.publicationRevision !== manifest.publicationRevision ||
      envelope.evaluationRoundId !== manifest.evaluationRoundId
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
    const subject =
      "checkKind" in detail.findingSubject
        ? focusFindingSubject(manifest.productId, detail.findingSubject)
        : axeFindingSubject(manifest.productId, detail.findingSubject);
    if (
      !subject ||
      detail.correlationVersion !== 2 ||
      canonical(subject) !== canonical(detail.findingSubject) ||
      detail.findingSubjectKey !== findingSubjectKey(subject)
    )
      throw new Error("Invalid finding subject or correlation version");
    if (
      "checkKind" in subject
        ? summary.checkKind !== subject.checkKind ||
          summary.observerKind !== undefined ||
          summary.ruleId !== undefined
        : summary.observerKind !== subject.observerKind ||
          summary.ruleId !== subject.ruleId ||
          summary.checkKind !== undefined
    )
      throw new Error("Summary identity differs from finding subject");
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
        observationOperationIds(obs).some((id) => !operationIds.has(id))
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
      (o) =>
        o.evaluationRoundId === manifest.evaluationRoundId &&
        o.outcome === "failed",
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
              o.evaluationRoundId === manifest.evaluationRoundId &&
              o.releaseId === releaseId &&
              o.outcome === "failed" &&
              o.experienceIds.includes(row.experienceId),
          )
        )
          throw new Error("Matrix membership mismatch");
    }
  }
}

/** Recognize an owned v1/v2 output directory for replacement only; never ingest it. */
async function validatePreviousDestination(destination: string): Promise<void> {
  const readJSON = async (path: string) =>
    JSON.parse(await readFile(join(destination, path), "utf8"));
  const manifest = await readJSON("index.json");
  const version = manifest.schemaVersion;
  const roundField = version === 1 ? "cycleId" : "evaluationRoundId";
  if (
    ![1, 2].includes(version) ||
    !/^r-[a-f0-9]{64}$/.test(manifest.publicationRevision ?? "") ||
    !manifest[roundField] ||
    manifest.paths?.experiences !== "experiences.json" ||
    manifest.paths?.findings !== "findings/index.json"
  )
    throw new Error("Destination is not a reporting dataset");
  const experiences = await readJSON("experiences.json");
  const findings = await readJSON("findings/index.json");
  if (
    !Array.isArray(experiences.experiences) ||
    !Array.isArray(findings.findings)
  )
    throw new Error("Destination is not a complete reporting dataset");
  const expected = new Set([
    "index.json",
    "experiences.json",
    "findings/index.json",
  ]);
  const documents = [manifest, experiences, findings];
  for (const summary of findings.findings) {
    if (
      !/^[A-Za-z0-9_-]+$/.test(summary.id) ||
      summary.detailHref !== `findings/${summary.id}.json` ||
      expected.has(summary.detailHref)
    )
      throw new Error("Invalid previous finding path");
    expected.add(summary.detailHref);
    const detail = await readJSON(summary.detailHref);
    if (canonical(detail.summary) !== canonical(summary))
      throw new Error("Invalid previous finding summary");
    documents.push(detail);
  }
  for (const document of documents)
    if (
      document.schemaVersion !== version ||
      document.publicationRevision !== manifest.publicationRevision ||
      document[roundField] !== manifest[roundField]
    )
      throw new Error("Mixed previous dataset revisions");
  const collectEvidence = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("availability" in value && value.availability === "available") {
      if (!("href" in value) || typeof value.href !== "string")
        throw new Error("Invalid previous evidence reference");
      const href = value.href;
      safePath(href);
      if (!href.startsWith("evidence/"))
        throw new Error("Invalid previous evidence path");
      expected.add(href);
    }
    for (const child of Object.values(value)) collectEvidence(child);
  };
  documents.forEach(collectEvidence);
  const directories = new Set(["findings"]);
  for (const file of expected) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++)
      directories.add(parts.slice(0, i).join("/"));
  }
  const actual = new Set<string>();
  const walk = async (relativePath = "") => {
    for (const entry of await readdir(join(destination, relativePath), {
      withFileTypes: true,
    })) {
      const path = relativePath ? `${relativePath}/${entry.name}` : entry.name;
      if (entry.isDirectory() && directories.has(path)) await walk(path);
      else if (entry.isFile() && expected.has(path)) actual.add(path);
      else throw new Error(`Destination contains unrelated content: ${path}`);
    }
  };
  await walk();
  if (actual.size !== expected.size)
    throw new Error("Destination is not a complete reporting dataset");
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
      if ((await lstat(destination)).isSymbolicLink())
        throw new Error("Destination is not a reporting dataset directory");
      if ((await readdir(destination)).length)
        await validatePreviousDestination(destination);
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
