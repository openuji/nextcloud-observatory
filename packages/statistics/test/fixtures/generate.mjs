import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { addExecution, cycle, emptyInput, releases } from "./builders.mjs";

const labels = {
  b: [
    "Open file list",
    "Open folder",
    "Return to parent",
    "Select file",
    "Clear selection",
    "Select folder",
    "Change sorting",
    "Change sort direction",
    "Open breadcrumb destination",
    "Return to file list",
  ],
  a: [
    "Open file actions",
    "Dismiss file actions",
    "Open folder actions",
    "Dismiss folder actions",
    "Open another file action menu",
    "Dismiss another file action menu",
    "Open actions for copy",
    "Choose copy",
  ],
  m: [
    "Choose move from file actions",
    "Open destination folder",
    "Select destination",
    "Cancel destination dialog",
    "Inspect copy destination",
    "Confirm copy",
  ],
};
export const baselineSubjects = Object.entries(labels).flatMap(
  ([prefix, list]) =>
    list.map((label, i) => ({ id: `${prefix}${i + 1}`, label })),
);
baselineSubjects.push(
  { id: "s1", label: "Prepare authenticated session" },
  { id: "selection-control", kind: "control", label: "File selection control" },
  { id: "file-action-control", kind: "control", label: "File action control" },
);

// Literal reviewed aliases; neither legacy findingDefinitions nor encounter order
// participates in correlation. These keys are independent of the implementation.
export const baselineAliases = [
  {
    id: "F1",
    candidateKey:
      '{"context":{},"kind":"axe","productId":"nextcloud","requirement":"accessible-name","roles":{"control":"urn:nextcloud:mock:selection-control"},"ruleId":"label","version":1}',
  },
  {
    id: "F2",
    candidateKey:
      '{"context":{},"kind":"axe","productId":"nextcloud","requirement":"accessible-name","roles":{"control":"urn:nextcloud:mock:file-action-control"},"ruleId":"button-name","version":1}',
  },
  {
    id: "F3",
    candidateKey:
      '{"context":{},"kind":"focus-restoration","modalities":{"invoking":"keyboard","returning":"keyboard"},"productId":"nextcloud","requirement":"focus-returns-to-opener","roles":{"invoking":"urn:nextcloud:mock:m1","returning":"urn:nextcloud:mock:m4"},"version":1}',
  },
];

export function makeBaseline() {
  const input = emptyInput(baselineSubjects);
  input.findingAliases = structuredClone(baselineAliases);
  for (const [i, date] of [
    "2026-12-07",
    "2026-12-10",
    "2026-12-14",
  ].entries()) {
    const evaluationCycle = cycle(`cycle-${i + 1}`, date);
    input.cycles.push(evaluationCycle);
    for (const release of releases)
      for (const journey of i === 0 ? ["A"] : ["A", "B"])
        for (const mode of ["default", "keyboard"]) {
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
          if (journey === "B" && i === 2)
            paths.push({
              id: "copy-dialog",
              subjects: ["a7", "a8", "m2", "m3", "m5", "m6"],
            });
          const checks = [];
          if (journey === "A")
            checks.push({
              method: "axe/label@1",
              path: main,
              at: "b4",
              control: "selection-control",
              outcome: "failed",
            });
          if (
            (journey === "A" && mode === "keyboard") ||
            (journey === "B" && mode === "default")
          )
            checks.push({
              method: "axe/button-name@1",
              path: main,
              at: journey === "A" ? "a1" : "m1",
              control: "file-action-control",
              outcome: release === "35.0.4" && i === 2 ? "passed" : "failed",
            });
          if (journey === "B" && mode === "keyboard")
            checks.push({
              method: "focus/restore@1",
              path: main,
              at: "m4",
              invoking: "m1",
              outcome:
                release === "35.0.4" || (release === "34.0.7" && i === 2)
                  ? "passed"
                  : "failed",
            });
          // These actual modalities are declared synthetic facts, not inferred by an adapter.
          addExecution(input, evaluationCycle, {
            release,
            journey,
            mode,
            actualModality: mode === "default" ? "mouse" : "keyboard",
            paths,
            checks,
          });
        }
  }
  return input;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: ".data/mock/evaluations.json" },
    },
  });
  await mkdir(dirname(values.out), { recursive: true });
  await writeFile(values.out, JSON.stringify(makeBaseline(), null, 2) + "\n");
  console.log(`Generated synthetic normalized evaluations: ${values.out}`);
}
