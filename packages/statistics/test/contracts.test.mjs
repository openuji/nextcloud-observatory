import test from "node:test";
import assert from "node:assert/strict";
import { makeBaseline } from "./fixtures/generate.mjs";
import { makeCorrelation } from "./fixtures/correlation.mjs";
import { canonical } from "../dist/canonical.js";
import { generate } from "../dist/index.js";
import {
  baselineInputs,
  correlationInputs,
  observations,
  onlyDetail,
  readJSON,
  report,
} from "./helpers.mjs";

test("production API rejects the original mock format; compatibility is test-only", async () => {
  const legacy = await readJSON("source-mock/mock-evaluations.json");
  assert.throws(
    () =>
      generate(baselineInputs(legacy), {
        productId: "nextcloud",
        asOf: "2026-12-14T09:00:00Z",
      }),
    /schemaVersion/,
  );
});
test("dangling references and conflicting immutable identities are rejected", () => {
  const input = makeCorrelation();
  input.evaluationRounds[0].executions[0].observations[0].operationIds.push(
    "mock:absent-operation",
  );
  assert.throws(
    () => report(correlationInputs(input)),
    /Dangling observation operation/,
  );
  const conflict = makeCorrelation();
  const original = conflict.evaluationRounds[0].executions[0].observations[0];
  conflict.evaluationRounds[0].executions[0].observations.push({
    ...original,
    outcome: "passed",
  });
  assert.throws(
    () => report(correlationInputs(conflict)),
    /Conflicting immutable observation/,
  );
});
test("conflicting subjects, aliases and semantic-operation claims are rejected", () => {
  const input = makeCorrelation();
  input.subjects.push({ ...input.subjects[0], label: "Conflicting label" });
  assert.throws(
    () => report(correlationInputs(input)),
    /Conflicting immutable subject/,
  );
  const aliases = makeCorrelation();
  aliases.subjectAliases = [
    { from: aliases.subjects[0].id, to: aliases.subjects[1].id },
    { from: aliases.subjects[1].id, to: aliases.subjects[0].id },
  ];
  assert.throws(
    () => report(correlationInputs(aliases)),
    /Cyclic subject alias/,
  );
  const topologyConflict = makeCorrelation();
  const obs =
    topologyConflict.evaluationRounds[0].executions[0].observations[0];
  obs.invokingOperationId = obs.returningOperationId;
  assert.throws(
    () => report(correlationInputs(topologyConflict)),
    /Conflicting invoking operation/,
  );
});
test("explicit membership expands composites without path-wide attribution", () => {
  const inputs = correlationInputs();
  inputs.evaluations.subjects.push({
    ...inputs.evaluations.subjects[0],
    id: "urn:nextcloud:mock:composite",
    members: inputs.experiences.experiences[0].subjects,
  });
  inputs.experiences = structuredClone(inputs.experiences);
  inputs.experiences.experiences[0].subjects = ["urn:nextcloud:mock:composite"];
  assert.deepEqual(onlyDetail(report(inputs)).summary.experienceIds, [
    "actions",
    "details",
  ]);
  inputs.evaluations.subjects
    .at(-1)
    .members.push("urn:nextcloud:mock:composite");
  assert.throws(() => report(inputs), /Cyclic subject membership/);
});
test("generation is pure, repeated results are identical, and declared row/column order is preserved", () => {
  const inputs = baselineInputs();
  const before = canonical(inputs);
  const one = report(inputs);
  assert.equal(canonical(inputs), before);
  assert.equal(canonical(report(inputs)), canonical(one));
  const reordered = structuredClone(inputs);
  reordered.evaluations.releases.reverse();
  reordered.experiences.experiences.reverse();
  const two = report(reordered);
  assert.deepEqual(two.manifest.releaseIds, ["35.0.4", "34.0.7", "33.0.12"]);
  assert.deepEqual(
    two.experiences.experiences.map((e) => e.experienceId),
    ["move-copy", "actions", "browse"],
  );
});
test("no prior completed round, wrong population, future requested round and invalid scope reject explicitly", () => {
  assert.throws(
    () => report(undefined, { asOf: "2026-12-01T00:00:00Z" }),
    /No completed round/,
  );
  assert.throws(
    () => report(undefined, { population: "pr" }),
    /No completed round/,
  );
  assert.throws(
    () =>
      report(undefined, {
        asOf: "2026-12-10T09:00:00Z",
        evaluationRoundId: "cycle-3",
      }),
    /No completed round/,
  );
  assert.throws(
    () =>
      report(undefined, {
        scope: {
          platform: "native",
          touchpoint: "app",
          browser: "none",
          device: "phone",
        },
      }),
    /No completed round/,
  );
});
test("native, PR and unfinished evaluationRounds cannot displace the selected desktop release round", () => {
  const input = makeBaseline();
  for (const [id, mutate] of [
    [
      "native-round",
      (c) => {
        c.scope.touchpoint = "native";
      },
    ],
    [
      "pr-round",
      (c) => {
        c.population = "pr";
      },
    ],
    [
      "unfinished-round",
      (c) => {
        delete c.finishedAt;
      },
    ],
  ]) {
    const c = {
      ...structuredClone(input.evaluationRounds.at(-1)),
      id,
      plannedExecutions: [],
      executions: [],
    };
    mutate(c);
    input.evaluationRounds.push(c);
  }
  assert.equal(
    report(baselineInputs(input)).manifest.evaluationRoundId,
    "cycle-3",
  );
});

test("in-scope native segments cannot silently enter a desktop web report", () => {
  const input = makeCorrelation();
  input.evaluationRounds[0].executions[0].segments[0].touchpoint = "native";
  assert.throws(
    () => report(correlationInputs(input)),
    /conflicts with round touchpoint/,
  );
});
test("a second product uses the same generation functions and its own catalogue", () => {
  const inputs = correlationInputs();
  inputs.evaluations.productId = "another-product";
  for (const c of inputs.evaluations.evaluationRounds)
    c.productId = "another-product";
  const dataset = report(inputs, { productId: "another-product" });
  assert.equal(dataset.manifest.productId, "another-product");
  assert.equal(onlyDetail(dataset).summary.failureObservationCount, 6);
  assert.notEqual(
    onlyDetail(dataset).summary.id,
    onlyDetail(report(correlationInputs())).summary.id,
  );
});
test("future observations do not leak into an earlier as-of report", () => {
  const input = makeCorrelation();
  const future = observations(input)[0];
  future.observedAt = "2026-12-15T10:00:00Z";
  const detail = onlyDetail(report(correlationInputs(input)));
  assert.equal(detail.summary.failureObservationCount, 5);
  assert.ok(!detail.observations.some((o) => o.id === future.id));
  assert.ok(detail.observations.every((o) => o.observedAt === undefined));
});
