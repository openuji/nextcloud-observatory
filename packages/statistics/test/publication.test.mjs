import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  mkdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { canonical } from "../dist/canonical.js";
import { publish, validateDataset } from "../dist/index.js";
import { correlationInputs, onlyDetail, report, root } from "./helpers.mjs";

const execute = promisify(execFile);

test("staged local publication writes a coherent deterministic dataset with resolving evidence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "statistics-publication-"));
  const outDir = join(dir, "report");
  try {
    const dataset = report(correlationInputs());
    await publish(dataset, { outDir });
    const manifest = JSON.parse(
      await readFile(join(outDir, "index.json"), "utf8"),
    );
    assert.deepEqual(manifest, dataset.manifest);
    assert.equal(
      await readFile(join(outDir, manifest.paths.experiences), "utf8"),
      canonical(dataset.experiences) + "\n",
    );
    const detail = onlyDetail(dataset);
    assert.equal(
      await readFile(join(outDir, detail.summary.detailHref), "utf8"),
      canonical(detail) + "\n",
    );
    for (const asset of dataset.evidence)
      assert.equal(
        await readFile(join(outDir, asset.href), "utf8"),
        asset.content,
      );
    await publish(dataset, { outDir });
    assert.deepEqual(await readdir(dir), ["report"]);
    assert.equal(
      await readFile(join(outDir, "index.json"), "utf8"),
      canonical(manifest) + "\n",
    );
    const invalid = structuredClone(dataset);
    invalid.findings.publicationRevision = "wrong-revision";
    await assert.rejects(
      publish(invalid, { outDir }),
      /Mixed dataset revisions/,
    );
    assert.equal(
      await readFile(join(outDir, "index.json"), "utf8"),
      canonical(manifest) + "\n",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("validation rejects divergent summaries, counts, unresolved references, unsafe paths and missing evidence", () => {
  const source = report(correlationInputs());
  for (const [mutate, expected] of [
    [
      (d) => {
        d.details[d.findings.findings[0].id].summary = {
          ...d.findings.findings[0],
          title: "different",
        };
      },
      /summaries differ/,
    ],
    [
      (d) => {
        d.experiences.experiences[0].releases["33.0.12"].findingCount = 99;
      },
      /count mismatch/,
    ],
    [
      (d) => {
        d.details[d.findings.findings[0].id].observations[0].operationIds = [
          "mock:missing",
        ];
      },
      /Unresolved observation/,
    ],
    [
      (d) => {
        d.evidence[0].href = "../escape";
      },
      /Unsafe dataset path/,
    ],
    [
      (d) => {
        d.evidence = [];
      },
      /Unresolved evidence/,
    ],
  ]) {
    const altered = structuredClone(source);
    mutate(altered);
    assert.throws(() => validateDataset(altered), expected);
  }
});
test("CLI generates data from local inputs and reports invalid invocations without publishing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "statistics-cli-"));
  const cwd = fileURLToPath(root);
  const input = join(dir, "evaluations.json");
  const out = join(dir, "reports");
  try {
    await execute(
      process.execPath,
      ["packages/statistics/test/fixtures/generate.mjs", "--out", input],
      { cwd },
    );
    const args = [
      "packages/statistics/dist/cli.js",
      "--input",
      input,
      "--experiences",
      "observatories/nextcloud/experiences.yaml",
      "--issues",
      "packages/statistics/test/fixtures/issues.yaml",
      "--snapshots",
      "packages/statistics/test/fixtures/issue-snapshots.json",
      "--as-of",
      "2026-12-14T09:00:00Z",
      "--out",
      out,
    ];
    const { stdout } = await execute(process.execPath, args, { cwd });
    assert.match(stdout, /Published 3 synthetic=true findings/);
    assert.equal(
      JSON.parse(await readFile(join(out, "index.json"), "utf8")).synthetic,
      true,
    );
    await assert.rejects(
      execute(process.execPath, ["packages/statistics/dist/cli.js"], { cwd }),
      (error) => error.stderr.includes("Missing --input"),
    );
    const help = await execute(
      process.execPath,
      ["packages/statistics/dist/cli.js", "--help"],
      { cwd },
    );
    assert.match(help.stdout, /--as-of/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("failed staging preserves the prior dataset and removes temporary output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "statistics-stage-failure-"));
  const outDir = join(dir, "report");
  try {
    const dataset = report(correlationInputs());
    await publish(dataset, { outDir });
    const before = await readFile(join(outDir, "index.json"), "utf8");
    const impossible = structuredClone(dataset);
    impossible.evidence.push({
      href: `${dataset.evidence[0].href}/child.json`,
      contentType: "application/json",
      content: "{}",
    });
    await assert.rejects(publish(impossible, { outDir }));
    assert.equal(await readFile(join(outDir, "index.json"), "utf8"), before);
    assert.deepEqual(await readdir(dir), ["report"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("publication refuses to replace an unrelated nonempty directory", async () => {
  const dir = await mkdtemp(
    join(tmpdir(), "statistics-unrelated-destination-"),
  );
  const outDir = join(dir, "unrelated");
  try {
    await mkdir(outDir);
    await writeFile(join(outDir, "keep.txt"), "Keep this file.");
    await assert.rejects(publish(report(), { outDir }));
    assert.equal(
      await readFile(join(outDir, "keep.txt"), "utf8"),
      "Keep this file.",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
