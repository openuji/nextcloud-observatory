import test, { mock } from "node:test";
import { createRequire, syncBuiltinESMExports } from "node:module";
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
    assert.match(help.stdout, /--evaluation-round/);
    assert.doesNotMatch(help.stdout, /--cycle/);
    await assert.rejects(
      execute(process.execPath, [...args, "--cycle", "cycle-3"], { cwd }),
      (error) => error.stderr.includes("Unknown option"),
    );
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

test("one-time replacement accepts frozen generated v1 output and then v2 output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "statistics-v1-migration-"));
  const outDir = join(dir, "report");
  const previous = JSON.parse(
    await readFile(
      new URL("./fixtures/published-v1.json", import.meta.url),
      "utf8",
    ),
  );
  try {
    await mkdir(join(outDir, "findings"), { recursive: true });
    for (const [path, content] of Object.entries(previous.files))
      await writeFile(join(outDir, path), canonical(content) + "\n");
    const dataset = report();
    await publish(dataset, { outDir });
    assert.deepEqual(
      JSON.parse(await readFile(join(outDir, "index.json"), "utf8")),
      dataset.manifest,
    );
    await publish(dataset, { outDir });
    assert.deepEqual(await readdir(dir), ["report"]);
    assert.equal(
      JSON.parse(await readFile(join(outDir, "findings/F3.json"), "utf8"))
        .correlationVersion,
      2,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("replacement refuses extra files, extra directories and incomplete old generated output", async () => {
  for (const extra of ["file", "directory", "missing-file"]) {
    const dir = await mkdtemp(join(tmpdir(), "statistics-owned-destination-"));
    const outDir = join(dir, "report");
    try {
      await publish(report(correlationInputs()), { outDir });
      const before = await readFile(join(outDir, "index.json"), "utf8");
      if (extra === "file")
        await writeFile(join(outDir, "keep.txt"), "Unrelated file");
      else if (extra === "directory") await mkdir(join(outDir, "unrelated"));
      else await rm(join(outDir, "experiences.json"));
      await assert.rejects(publish(report(), { outDir }));
      assert.equal(await readFile(join(outDir, "index.json"), "utf8"), before);
      if (extra === "file")
        assert.equal(
          await readFile(join(outDir, "keep.txt"), "utf8"),
          "Unrelated file",
        );
      assert.deepEqual(await readdir(dir), ["report"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test("failed promotion rolls back the previous directory and cleans staging", async () => {
  const dir = await mkdtemp(join(tmpdir(), "statistics-rollback-"));
  const outDir = join(dir, "report");
  const fs = createRequire(import.meta.url)("node:fs/promises");
  const originalRename = fs.rename;
  let replacement;
  try {
    await publish(report(correlationInputs()), { outDir });
    const before = await readFile(join(outDir, "index.json"), "utf8");
    replacement = mock.method(fs, "rename", async (from, to) => {
      if (from.endsWith("/dataset"))
        throw new Error("Synthetic promotion failure");
      return originalRename(from, to);
    });
    syncBuiltinESMExports();
    await assert.rejects(
      publish(report(), { outDir }),
      /Synthetic promotion failure/,
    );
    assert.equal(await readFile(join(outDir, "index.json"), "utf8"), before);
    assert.deepEqual(await readdir(dir), ["report"]);
  } finally {
    replacement?.mock.restore();
    syncBuiltinESMExports();
    await rm(dir, { recursive: true, force: true });
  }
});
