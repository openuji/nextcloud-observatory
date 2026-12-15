import { z } from "zod";

const id = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/, "Use a qualified identity");
const text = z.string().min(1);
const time = z.iso.datetime({ offset: true });
const strings = z.array(text);
const roles = z.record(text, id);
const context = z.record(text, text);

export const evidenceSchema = z.discriminatedUnion("availability", [
  z.object({
    availability: z.literal("available"),
    href: text,
    contentType: text,
    anchor: text,
  }),
  z.object({ availability: z.literal("unavailable"), reason: text }),
]);

const plannedOperation = z.object({
  id,
  subjectId: id,
  journeyId: text,
  inScope: z.boolean(),
});
const check = z.object({
  id,
  methodId: text,
  methodVersion: text,
  roles,
  context: context.optional(),
  atOperationId: id,
  targetOperationIds: z.array(id),
  roleOperationIds: z.record(text, id),
  intendedModalities: context.optional(),
  applicability: z.enum(["applicable", "not-applicable", "unknown"]),
  scope: z.enum(["check", "scan"]),
});
const operation = z.object({
  id,
  planId: id.optional(),
  subjectId: id,
  inScope: z.boolean(),
  kind: z.enum(["state", "interaction", "control-flow"]),
  outcome: z.enum(["passed", "failed", "unverifiable", "not-executed"]),
  occurrence: context.optional(),
  modalityId: text.optional(),
  materialisationId: text.optional(),
  attempts: z.array(
    z.object({
      id,
      modalityId: text.optional(),
      materialisationId: text.optional(),
      outcome: z.enum(["passed", "failed", "unverifiable", "not-executed"]),
      fallbackOf: id.optional(),
      gestures: strings.optional(),
    }),
  ),
  evidence: z.array(evidenceSchema),
});
const observation = z.object({
  id,
  checkId: id.optional(),
  scanId: id.optional(),
  methodId: text,
  methodVersion: text,
  roles,
  context: context.optional(),
  operationIds: z.array(id).min(1),
  atOperationId: id,
  targetOperationIds: z.array(id),
  roleOperationIds: z.record(text, id),
  roleAttemptIds: z.record(text, id).optional(),
  // Unknown result strings are retained in diagnostics, not coerced into a verdict.
  outcome: text,
  reason: text.optional(),
  observedAt: time.optional(),
  evidence: z.array(evidenceSchema),
});
const scope = z.object({
  platform: text,
  touchpoint: text,
  browser: text,
  device: text,
});

export const evaluationSchema = z.object({
  schemaVersion: z.literal(2),
  synthetic: z.boolean(),
  productId: text,
  sourceRevision: text,
  releases: z.array(z.object({ id: text, track: text.optional() })).min(1),
  subjects: z.array(
    z.object({
      id,
      kind: text,
      label: text,
      documentId: id,
      revision: text,
      sourceIds: strings,
      members: z.array(id).optional(),
    }),
  ),
  subjectAliases: z.array(z.object({ from: id, to: id })),
  // Small reviewed identity corrections only; not observation-to-finding assignments.
  findingAliases: z.array(
    z.object({ candidateKey: text, id: z.string().regex(/^[A-Za-z0-9_-]+$/) }),
  ),
  methods: z.array(
    z.object({
      id: text,
      version: text,
      kind: z.enum(["focus-restoration", "axe"]),
      requirement: text,
      label: text,
      expectedBehavior: text,
      ruleId: text.optional(),
    }),
  ),
  cycles: z.array(
    z.object({
      id: text,
      productId: text,
      population: z.enum(["release", "pr"]),
      scope,
      startedAt: time,
      finishedAt: time.optional(),
      slots: z.array(
        z.object({
          id,
          releaseId: text,
          testId: text,
          inputModeId: text,
          expectationsKnown: z.boolean(),
          operations: z.array(plannedOperation),
          checks: z.array(check),
        }),
      ),
      executions: z.array(
        z.object({
          id,
          slotId: id,
          testId: text,
          releaseId: text,
          environment: z.object({
            fixtureRevision: text,
            configRevision: text,
            toolRevision: text,
            modelRevision: text,
            conditions: context,
          }),
          outcome: z.enum(["completed", "failed", "blocked", "not-applicable"]),
          segments: z.array(
            z.object({
              id,
              journeyId: text,
              touchpoint: text,
              resolver: z.object({
                id: text,
                revision: text.optional(),
                policies: context.optional(),
              }),
              selection: context.optional(),
              paths: z.array(
                z.object({
                  id,
                  proposal: text,
                  source: text,
                  operations: z.array(operation),
                }),
              ),
            }),
          ),
          observations: z.array(observation),
        }),
      ),
    }),
  ),
  evidenceAssets: z.array(
    z.object({ href: text, contentType: text, content: z.string() }),
  ),
});

export const experiencesSchema = z.object({
  revision: text,
  experiences: z.array(
    z.object({ id: text, label: text, subjects: z.array(id) }),
  ),
});
export const issuesSchema = z.object({
  revision: text,
  associations: z.array(z.object({ findingId: text, url: z.url() })),
});
export const snapshotsSchema = z.array(
  z.object({
    url: z.url(),
    status: z.enum(["open", "closed", "unknown"]),
    observedAt: time,
    synthetic: z.boolean(),
  }),
);
export const selectionSchema = z.object({
  productId: text,
  population: z.enum(["release", "pr"]).default("release"),
  scope: scope.default({
    platform: "desktop",
    touchpoint: "web",
    browser: "chromium",
    device: "desktop",
  }),
  cycleId: text.optional(),
  asOf: time,
  issueAsOf: time.optional(),
});

export type EvaluationInput = z.infer<typeof evaluationSchema>;
export type ExperienceCatalogue = z.infer<typeof experiencesSchema>;
export type IssueAssociations = z.infer<typeof issuesSchema>;
export type IssueSnapshots = z.infer<typeof snapshotsSchema>;
export type ReportSelection = z.input<typeof selectionSchema>;
export type Scope = z.infer<typeof scope>;
export type Cycle = EvaluationInput["cycles"][number];
export type Slot = Cycle["slots"][number];
export type Execution = Cycle["executions"][number];
export type Segment = Execution["segments"][number];
export type Path = Segment["paths"][number];
export type Operation = Path["operations"][number];
export type Observation = Execution["observations"][number];
export type Check = Slot["checks"][number];
export type Method = EvaluationInput["methods"][number];
export type Evidence = z.infer<typeof evidenceSchema>;
export interface GenerationInputs {
  evaluations: EvaluationInput;
  experiences: ExperienceCatalogue;
  issues: IssueAssociations;
  snapshots: IssueSnapshots;
}
