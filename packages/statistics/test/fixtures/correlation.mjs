import {
  addExecution,
  round,
  emptyInput,
  releases,
  subjectId,
} from "./builders.mjs";

export const correlationExperiences = {
  revision: "correlation-experiences-1",
  experiences: [
    {
      id: "actions",
      label: "Access file actions",
      subjects: [subjectId("open-settings")],
    },
    {
      id: "details",
      label: "Inspect file details",
      subjects: [subjectId("close-settings")],
    },
  ],
};

export function makeCorrelation({ subsequent = false } = {}) {
  const input = emptyInput([{ id: "open-settings" }, { id: "close-settings" }]);
  const matrix = [
    {
      path: "document-settings",
      resolver: "scenario",
      results: ["failed", "failed", "passed"],
    },
    {
      path: "image-settings",
      resolver: "scenario",
      results: ["failed", "failed", "passed"],
    },
    {
      path: "sidebar-settings",
      resolver: "scenario",
      results: ["failed", "passed", "passed"],
    },
    {
      path: "invocation-exploration",
      resolver: "custom",
      results: ["failed", "passed", "passed"],
    },
  ];
  for (const n of subsequent ? [1, 2] : [1]) {
    const c = round(`correlation-${n}`, n === 1 ? "2026-12-13" : "2026-12-14");
    input.evaluationRounds.push(c);
    for (const path of matrix)
      for (const [index, release] of releases.entries()) {
        addExecution(input, c, {
          release,
          journey: path.path,
          name: `${path.path}/${release}`,
          mode: "keyboard",
          actualModality: "keyboard",
          resolver: path.resolver,
          paths: [
            {
              id: path.path,
              fileInstance: path.path.includes("image")
                ? "image-42"
                : "document-17",
              subjects: ["open-settings", "close-settings"],
            },
          ],
          checks: [
            {
              checkKind: "urn:openuji:check:focus-restore",
              path: path.path,
              invoking: "open-settings",
              returning: "close-settings",
              outcome:
                n === 2 && index === 0 && path.path === "document-settings"
                  ? "passed"
                  : path.results[index],
            },
          ],
          evidence: true,
        });
      }
  }
  return input;
}
