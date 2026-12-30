import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evidenceSchema, generateExperiences, generateFindingDetails, generateFindings } from "../dist/index.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const experiences = [{ id: "dialogs", label: "Dialogs", subjects: ["open"] }];

const passed = { kind: "passed" };
const failed = { kind: "failed", observed: "Focus is on the page body" };
const unverifiable = { kind: "unverifiable", reason: "The control is gone" };

/** A case that declares one check per outcome and opens and closes the dialog once for each. */
function dialogCase(outcomes, { id = "case", kind = "completed", input = "keyboard" } = {}) {
  const checks = outcomes.map((_, index) => `check-${index}`);
  const step = (name, transition) => ({ id: name, transition, input, actions: [] });
  const performed = {
    steps: checks.flatMap((check) => [step(`${check}-open`, "open"), step(`${check}-close`, "close")]),
    observations: checks.flatMap((check, index) =>
      outcomes[index]
        ? [{ check, invokingStep: `${check}-open`, returningStep: `${check}-close`, outcome: outcomes[index] }]
        : [],
    ),
    trace: { kind: "unavailable", reason: "Not recorded" },
  };
  return {
    id,
    checks: checks.map((check) => ({
      id: check, kind: "focus-restore", invokingTransition: "open", returningTransition: "close",
    })),
    execution: {
      kind,
      ...(kind === "completed" ? {} : { reason: "Stopped" }),
      ...(kind === "not-started" ? {} : performed),
    },
  };
}

function evaluation(day, cases, release = "1.0") {
  return {
    round: { id: `round-${day}`, finishedAt: `2026-01-0${day}T00:00:00Z` },
    release,
    transitions: { open: "Open", close: "Close" },
    cases,
  };
}

const cellsOf = (...evidence) => generateExperiences(evidenceSchema.parse(evidence), experiences).experiences[0].cells;
const findingsOf = (...evidence) => generateFindings(evidenceSchema.parse(evidence), experiences, []);

/** The state of a finding that failed in round 1, given the cases of round 2. */
function stateAfter(firstCases, secondCases) {
  const [release] = findingsOf(evaluation(1, firstCases), evaluation(2, secondCases))[0].releases;
  return [release.state, ...(release.reasons ?? []).map(({ kind }) => kind)];
}

test("coverage follows from declared checks and their results", () => {
  const coverage = (outcomes, options) => {
    const [cell] = cellsOf(evaluation(1, [dialogCase(outcomes, options)]));
    return [cell.coverage, cell.findings?.length, ...(cell.gaps ?? []).map(({ kind }) => kind)];
  };
  assert.deepEqual(coverage([passed]), ["evaluated", 0]);
  assert.deepEqual(coverage([passed, failed]), ["evaluated", 1]);
  assert.deepEqual(coverage([passed, unverifiable]), ["partial", 0, "unverifiable"]);
  assert.deepEqual(coverage([failed, undefined], { kind: "interrupted" }), ["partial", 1, "not-reached"]);
  assert.deepEqual(coverage([undefined]), ["not-evaluated", undefined, "no-result"]);
  assert.deepEqual(coverage([undefined], { kind: "not-started" }), ["not-evaluated", undefined, "not-started"]);
});

test("a release without evidence in the latest round stays visible and settles nothing", () => {
  const evidence = [
    evaluation(1, [dialogCase([failed])], "1.0"),
    evaluation(1, [dialogCase([passed])], "2.0"),
    evaluation(2, [dialogCase([passed])], "2.0"),
  ];
  assert.deepEqual(cellsOf(...evidence), [
    { release: "1.0", coverage: "no-evidence" },
    { release: "2.0", coverage: "evaluated", findings: [] },
  ]);
  assert.deepEqual(findingsOf(...evidence)[0].releases, [
    { release: "1.0", state: "not-re-evaluated", reasons: [{ kind: "no-evidence" }] },
  ]);
});

test("a finding is resolved only when every failed occurrence was repeated and passed", () => {
  const elsewhere = dialogCase([passed], { id: "elsewhere" });
  assert.deepEqual(stateAfter([dialogCase([failed])], [dialogCase([passed])]), ["resolved"]);
  assert.deepEqual(stateAfter([dialogCase([failed])], [dialogCase([failed])]), ["failing"]);
  assert.deepEqual(stateAfter([dialogCase([failed])], [elsewhere]), ["not-re-evaluated", "not-planned"]);
  assert.deepEqual(stateAfter([dialogCase([failed])], [dialogCase([unverifiable])]), ["not-re-evaluated", "unverifiable"]);
  assert.deepEqual(stateAfter([dialogCase([failed])], [dialogCase([passed, undefined])]), ["not-re-evaluated", "no-result"]);
});

test("finding identity depends on the input that was performed", () => {
  const pointer = dialogCase([failed], { input: "pointer" });
  const [keyboardFinding, pointerFinding] = findingsOf(evaluation(1, [dialogCase([failed])]), evaluation(2, [pointer]));
  assert.notEqual(keyboardFinding.slug, pointerFinding.slug);
  assert.deepEqual(stateAfter([dialogCase([failed])], [pointer]), ["not-re-evaluated", "other-input"]);

  const separatePointerCase = dialogCase([failed], { id: "pointer", input: "pointer" });
  assert.deepEqual(stateAfter([dialogCase([failed])], [dialogCase([passed]), separatePointerCase]), ["resolved"]);
});

test("repeated occurrences of one check are one finding with separate observations", () => {
  const evidence = evidenceSchema.parse([evaluation(1, [dialogCase([failed, failed])])]);
  const [detail, ...others] = Object.values(generateFindingDetails(evidence, experiences, []));
  assert.deepEqual(others, []);
  assert.deepEqual(detail.observations.map(({ check }) => check), ["check-0", "check-1"]);
});

test("contradictory evidence is rejected", () => {
  const contradiction = dialogCase([passed]);
  contradiction.checks[0].returningTransition = "open";
  assert.throws(() => evidenceSchema.parse([evaluation(1, [contradiction])]), /other transitions than the check declares/);
  const twice = evaluation(1, [dialogCase([passed])]);
  assert.throws(() => evidenceSchema.parse([twice, twice]), /evaluated more than once/);
});

test("the committed dummy views match the dummy input", () => {
  const output = mkdtempSync(join(tmpdir(), "statistics-"));
  try {
    execFileSync(process.execPath, [join(packageRoot, "dist/cli.js"), join(packageRoot, "dummy/input"), output]);
    for (const name of ["experiences.json", "findings.json", "finding.json"]) {
      assert.equal(readFileSync(join(packageRoot, "dummy/views", name), "utf8"), readFileSync(join(output, name), "utf8"), name);
    }
  } finally {
    rmSync(output, { recursive: true });
  }
});
