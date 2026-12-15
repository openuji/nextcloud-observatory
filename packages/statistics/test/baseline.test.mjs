import test from "node:test";
import assert from "node:assert/strict";
import { makeBaseline } from "./fixtures/generate.mjs";
import { readLegacy } from "./fixtures/legacy-reader.mjs";
import { baselineInputs, readJSON, report, verification } from "./helpers.mjs";

function assertBaseline(dataset) {
  const rows = dataset.experiences.experiences;
  assert.equal(dataset.manifest.evaluationRoundId, "cycle-3");
  assert.equal(
    dataset.manifest.evaluationRoundFinishedAt,
    "2026-12-14T09:00:00Z",
  );
  assert.deepEqual(dataset.manifest.releaseIds, [
    "33.0.12",
    "34.0.7",
    "35.0.4",
  ]);
  assert.equal(dataset.manifest.incomplete, false);
  assert.deepEqual(
    rows.map((e) => e.experienceId),
    ["browse", "actions", "move-copy"],
  );
  assert.deepEqual(
    rows.map((e) => e.journeyIds),
    [["A"], ["A", "B"], ["B"]],
  );
  assert.deepEqual(
    rows.map((e) => Object.values(e.releases).map((c) => c.findingIds)),
    [
      [["F1"], ["F1"], ["F1"]],
      [["F2"], ["F2"], []],
      [["F2", "F3"], ["F2"], []],
    ],
  );
  assert.ok(
    rows.every((e) =>
      Object.values(e.releases).every((c) => c.availability === "evaluated"),
    ),
  );
  assert.deepEqual(
    dataset.findings.findings.map((f) => [
      f.id,
      f.failureObservationCount,
      f.affectedReleases,
    ]),
    [
      ["F1", 6, ["33.0.12", "34.0.7", "35.0.4"]],
      ["F2", 4, ["33.0.12", "34.0.7"]],
      ["F3", 1, ["33.0.12"]],
    ],
  );
  assert.equal(
    dataset.findings.findings.reduce(
      (n, f) => n + f.failureObservationCount,
      0,
    ),
    11,
  );
  assert.deepEqual(dataset.details.F2.summary.currentExperienceIds, [
    "actions",
    "move-copy",
  ]);
  assert.deepEqual(dataset.details.F2.summary.currentJourneyIds, ["A", "B"]);
  assert.equal(dataset.details.F1.summary.issues[0].status, "open");
  assert.deepEqual(dataset.details.F2.summary.issues, []);
  assert.equal(dataset.details.F3.summary.issues[0].status, "closed");
  assert.equal(
    dataset.findings.findings.filter((f) => f.issues.length).length,
    2,
  );
  for (const release of dataset.manifest.releaseIds)
    assert.ok(
      Object.values(verification(dataset.details.F3, "cycle-1", release)).every(
        (set) => set.length === 0,
      ),
    );
  for (const [round, expected] of [
    ["cycle-2", ["failed", "failed", "passed"]],
    ["cycle-3", ["failed", "passed", "passed"]],
  ]) {
    for (const [i, release] of dataset.manifest.releaseIds.entries()) {
      const results = verification(dataset.details.F3, round, release);
      assert.equal(results[expected[i]].length, 1);
      assert.equal(Object.values(results).flat().length, 1);
    }
  }
  assert.equal(
    dataset.details.F3.observations.filter(
      (o) => o.evaluationRoundId === "cycle-2" && o.outcome === "failed",
    ).length,
    2,
  );
  assert.equal(
    dataset.details.F3.observations.filter(
      (o) => o.evaluationRoundId === "cycle-3" && o.outcome === "failed",
    ).length,
    1,
  );
  assert.equal(
    dataset.details.F3.summary.firstFailureRoundFinishedAt,
    "2026-12-10T09:00:00Z",
  );
  assert.equal(
    dataset.details.F3.summary.lastFailureRoundFinishedAt,
    "2026-12-14T09:00:00Z",
  );
  assert.ok(
    dataset.details.F3.observations.every((o) => o.observedAt === undefined),
  );
  assert.ok(
    dataset.details.F2.observations.some(
      (o) =>
        o.releaseId === "35.0.4" &&
        o.evaluationRoundId === "cycle-2" &&
        o.materialisationRefs.includes("keyboard/a1/variant-2"),
    ),
  );
  for (const finding of dataset.findings.findings) {
    assert.deepEqual(finding, dataset.details[finding.id].summary);
    assert.ok(!("status" in finding));
    assert.ok(!("lifecycle" in dataset.details[finding.id]));
  }
}

test("extended mock matches literal MVP baseline expectations", () =>
  assertBaseline(report()));
test("unchanged supplied original fixture matches the same literal expectations through test-only mapping", async () => {
  assertBaseline(
    report(
      baselineInputs(
        readLegacy(await readJSON("source-mock/mock-evaluations.json")),
      ),
    ),
  );
});
test("only the selected round contributes to current counts", () => {
  const dataset = report(undefined, {
    evaluationRoundId: "cycle-2",
    asOf: "2026-12-10T09:00:00Z",
  });
  assert.equal(dataset.details.F3.summary.failureObservationCount, 2);
  assert.deepEqual(dataset.details.F3.summary.affectedReleases, [
    "33.0.12",
    "34.0.7",
  ]);
  assert.ok(
    dataset.details.F3.observations.every(
      (o) => o.evaluationRoundId === "cycle-2",
    ),
  );
  assert.equal(dataset.details.F3.summary.issues[0].status, "unknown");
});
test("supplied blocked, missing, unverifiable, absent and unexecuted cases preserve their meaning", async () => {
  const dataset = report(
    baselineInputs(
      readLegacy(
        await readJSON("source-mock/mock-evaluations-edge-cases.json"),
      ),
    ),
  );
  const rows = Object.fromEntries(
    dataset.experiences.experiences.map((e) => [e.experienceId, e]),
  );
  assert.equal(dataset.manifest.incomplete, true);
  assert.equal(rows.browse.releases["33.0.12"].availability, "evaluated");
  assert.equal(rows.browse.releases["34.0.7"].availability, "partial");
  assert.equal(rows.browse.releases["35.0.4"].availability, "partial");
  assert.equal(rows["move-copy"].releases["33.0.12"].availability, "partial");
  assert.equal(rows["move-copy"].releases["34.0.7"].availability, "partial");
  assert.equal(rows["move-copy"].releases["35.0.4"].availability, "partial");
  assert.equal(dataset.details.F3.summary.failureObservationCount, 1);
  assert.equal(
    verification(dataset.details.F3, "cycle-3", "34.0.7")["missing-result"]
      .length,
    1,
  );
  assert.equal(
    verification(dataset.details.F3, "cycle-3", "35.0.4").unverifiable.length,
    1,
  );
  assert.equal(
    verification(dataset.details.F1, "cycle-3", "34.0.7")["not-executed"]
      .length,
    1,
  );
  assert.ok(
    dataset.manifest.diagnostics.some((d) => d.code === "missing-execution"),
  );
});
test("latest completed round is selected even if all actual executions are absent", () => {
  const input = makeBaseline();
  input.evaluationRounds.at(-1).executions = [];
  const dataset = report(baselineInputs(input));
  assert.equal(dataset.manifest.evaluationRoundId, "cycle-3");
  assert.equal(dataset.findings.findings.length, 3);
  assert.ok(
    dataset.findings.findings.every((f) => f.failureObservationCount === 0),
  );
  assert.ok(
    dataset.details.F3.verification.every(
      (v) =>
        v.results["not-executed"].length === 1 &&
        v.results["not-executed"][0].executionId === null &&
        v.results["not-executed"][0].observationId === undefined &&
        v.results["not-executed"][0].plannedCheck.intendedInvokingModalityId ===
          "keyboard",
    ),
  );
  assert.ok(
    dataset.experiences.experiences.every((e) =>
      Object.values(e.releases).every(
        (c) =>
          c.availability === "not-evaluated" &&
          c.findingCount === null &&
          c.findingIds.length === 0,
      ),
    ),
  );
});
