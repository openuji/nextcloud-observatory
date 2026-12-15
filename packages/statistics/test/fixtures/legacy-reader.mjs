// Baseline regression helper only. Never imported by src/ or the mock CLI.
import { addExecution, emptyInput, round } from "./builders.mjs";
import { baselineSubjects, baselineAliases } from "./generate.mjs";

export function readLegacy(legacy) {
  const input = emptyInput(baselineSubjects);
  input.findingAliases = structuredClone(baselineAliases);
  for (const originalRound of legacy.cycles) {
    const c = round(originalRound.id, originalRound.startedAt.slice(0, 10));
    input.evaluationRounds.push(c);
    // The full synthetic plan exists independently of missing/blocked actual records.
    const planRoundNumber = Number(c.id.split("-")[1]);
    for (const plannedId of originalRound.plannedExecutionIds) {
      const [, release, journey, mode] = plannedId.split("-");
      const original = originalRound.executions.find((e) => e.id === plannedId);
      const main = journey === "A" ? "browse-actions" : "move-dialog";
      const paths = [
        { id: "setup", journey: "setup", subjects: ["s1"] },
        {
          id: main,
          subjects:
            journey === "A"
              ? baselineSubjects
                  .filter((s) => /^(b\d+|a[1-6])$/.test(s.id))
                  .map((s) => s.id)
              : ["m1", "m2", "m3", "m4"],
        },
      ];
      if (journey === "B" && planRoundNumber === 3)
        paths.push({
          id: "copy-dialog",
          subjects: ["a7", "a8", "m2", "m3", "m5", "m6"],
        });
      const plannedChecks = [];
      const plannedAudits = [];
      if (journey === "A")
        plannedAudits.push({
          ruleId: "label",
          path: main,
          at: "b4",
          control: "selection-control",
        });
      if (
        (journey === "A" && mode === "keyboard") ||
        (journey === "B" && mode === "default")
      )
        plannedAudits.push({
          ruleId: "button-name",
          path: main,
          at: journey === "A" ? "a1" : "m1",
          control: "file-action-control",
        });
      if (journey === "B" && mode === "keyboard")
        plannedChecks.push({
          checkKind: "urn:openuji:check:focus-restore",
          path: main,
          returning: "m4",
          invoking: "m1",
        });
      const facts = (planned, legacyMethod) =>
        planned.map((check) => {
          const source = original?.checks.find(
            (c) =>
              c.methodId ===
              (check.ruleId ? `axe/${check.ruleId}@1` : legacyMethod),
          );
          return {
            ...check,
            outcome: source?.result?.outcome ?? null,
            reason: source?.result?.reason,
          };
        });
      const { plannedExecution, execution } = addExecution(input, c, {
        release,
        journey,
        mode,
        actualModality: mode === "default" ? "mouse" : "keyboard",
        executionId: `legacy:${plannedId}`,
        paths,
        checks: facts(plannedChecks, "focus/restore@1"),
        audits: facts(plannedAudits),
      });
      if (!original) {
        c.executions.pop();
        continue;
      }
      execution.outcome = original.status;
      if (!original.segments.length) {
        execution.segments = [];
        execution.observations = [];
        execution.auditCaptures = [];
        continue;
      }
      for (const segment of execution.segments)
        for (const path of segment.paths)
          for (const [index, op] of path.operations
            .filter((op) => op.kind === "transition")
            .entries()) {
            const source = original.segments
              .flatMap((s) => s.paths)
              .find((p) => p.id === path.proposal)?.operations[index];
            if (!source)
              throw new Error(
                "Legacy fixture plan changed; update explicit test-only mappings",
              );
            op.outcome =
              source.status === "completed" ? "passed" : source.status;
            op.materialisationId = source.materialisationId;
            if (op.outcome === "not-executed") {
              delete op.modalityId;
              delete op.materialisationId;
              op.attempts = [];
            } else
              op.attempts[0] = {
                ...op.attempts[0],
                materialisationId: source.materialisationId,
                outcome: op.outcome,
              };
          }
      for (const segment of execution.segments)
        for (const path of segment.paths)
          for (const [index, op] of path.operations.entries())
            if (op.kind === "state")
              op.outcome = path.operations[index - 1].outcome;
      if (!plannedExecution.operations.length)
        throw new Error("Missing fixture plan");
    }
  }
  return input;
}
