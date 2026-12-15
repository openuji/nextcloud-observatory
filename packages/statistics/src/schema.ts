import { z } from "zod";

const id = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9+.-]*:\S+$/, "Use a qualified identity");
const text = z.string().min(1);
const time = z.iso.datetime({ offset: true });
const strings = z.array(text);
const provenance = z.record(text, text);
const applicability = z.enum(["applicable", "not-applicable", "unknown"]);
const operationKind = z.enum(["state", "transition", "control-flow"]);
// Original identifiers and extension-owned references stay inspectable after qualification.
const source = z.object({
  runId: text.optional(),
  testId: text.optional(),
  id: text.optional(),
  executionId: text.optional(),
  at: text.optional(),
  target: text.optional(),
  references: z.record(text, z.union([text, strings])).optional(),
});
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
  kind: operationKind,
});
const check = z.object({
  id,
  checkKind: text,
  label: text.optional(),
  checkpointOperationId: id,
  targetOperationId: id.optional(),
  invokingTransitionId: id.optional(),
  returningTransitionId: id.optional(),
  // Extraction supplement: this is not a PlanCheck field upstream.
  returningOperationId: id.optional(),
  intendedInvokingModalityId: text.optional(),
  intendedReturningModalityId: text.optional(),
  applicability,
  source: source.optional(),
});
const auditScope = z.object({
  id,
  observerKind: z.literal("axe"),
  operationIds: z.array(id).min(1),
  controlIds: z.array(id),
  applicability,
  syntheticTargetRuleId: text.optional(),
  synthetic: z.literal(true).optional(),
});
const operation = z.object({
  id,
  planId: id.optional(),
  subjectId: id,
  inScope: z.boolean(),
  kind: operationKind,
  outcome: z.enum(["passed", "failed", "unverifiable", "not-executed"]),
  occurrence: provenance.optional(),
  source: source.optional(),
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
  observerId: text,
  observerKind: text,
  operationIds: z.array(id).min(1),
  checkpointOperationId: id,
  // Unknown result strings are retained in diagnostics, not coerced into a verdict.
  outcome: text,
  reason: text.optional(),
  observedAt: time.optional(),
  evidence: z.array(evidenceSchema),
  source: source.optional(),
  synthetic: z.literal(true).optional(),
  observerVersion: text.optional(),
  wcagRefs: strings.optional(),
});
const checkResult = observation.extend({
  type: z.literal("check-result"),
  checkId: id,
  checkKind: text,
  checkLabel: text.optional(),
  checkSource: source.optional(),
  targetOperationId: id.optional(),
  invokingTransitionId: id.optional(),
  returningTransitionId: id.optional(),
  invokingOperationId: id.optional(),
  returningOperationId: id.optional(),
  invokingAttemptId: id.optional(),
  returningAttemptId: id.optional(),
  rawResult: z
    .object({
      checkId: text,
      executionId: text,
      status: z.enum(["passed", "failed"]),
      message: text.optional(),
    })
    .optional(),
});
const axeNode = observation.extend({
  type: z.literal("axe-node"),
  observerKind: z.literal("axe"),
  auditId: id,
  scanId: text,
  category: z.enum(["violations", "passes", "incomplete", "inapplicable"]),
  ruleId: text,
  nodeIndex: z.number().int().nonnegative(),
  controlId: id.optional(),
  controlOperationId: id.optional(),
  targetSelectors: strings.optional(),
  ruleLabel: text.optional(),
  expectedBehavior: text.optional(),
  engineVersion: text.optional(),
});
const auditCapture = z.object({
  id,
  scopeId: id.optional(),
  plannedOperationId: id.optional(),
  observerId: text,
  observerKind: z.literal("axe"),
  operationId: id,
  status: z.enum(["completed", "failed", "not-applicable"]),
  auditId: id.optional(),
  evidence: z.array(evidenceSchema),
  reason: text.optional(),
  engineVersion: text.optional(),
  synthetic: z.literal(true).optional(),
});
const scope = z.object({
  platform: text,
  touchpoint: text,
  browser: text,
  device: text,
});
export const evaluationSchema = z.object({
  schemaVersion: z.literal(3),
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
  findingAliases: z.array(
    z.object({
      findingSubjectKey: text,
      id: z.string().regex(/^[A-Za-z0-9_-]+$/),
    }),
  ),
  evaluationRounds: z.array(
    z.object({
      id: text,
      productId: text,
      population: z.enum(["release", "pr"]),
      scope,
      startedAt: time,
      finishedAt: time.optional(),
      plannedExecutions: z.array(
        z.object({
          id,
          releaseId: text,
          testId: text,
          inputModeId: text,
          expectationsKnown: z.boolean(),
          operations: z.array(plannedOperation),
          checks: z.array(check),
          auditScopes: z.array(auditScope),
        }),
      ),
      executions: z.array(
        z.object({
          id,
          plannedExecutionId: id,
          testId: text,
          releaseId: text,
          checkObservers: z.record(id, text).optional(),
          environment: z.object({
            fixtureRevision: text,
            configRevision: text,
            toolRevision: text,
            modelRevision: text,
            conditions: provenance,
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
                policies: provenance.optional(),
              }),
              selection: provenance.optional(),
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
          auditCaptures: z.array(auditCapture),
          observations: z.array(
            z.discriminatedUnion("type", [checkResult, axeNode]),
          ),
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
  evaluationRoundId: text.optional(),
  asOf: time,
  issueAsOf: time.optional(),
});
export type EvaluationInput = z.infer<typeof evaluationSchema>;
export type ExperienceCatalogue = z.infer<typeof experiencesSchema>;
export type IssueAssociations = z.infer<typeof issuesSchema>;
export type IssueSnapshots = z.infer<typeof snapshotsSchema>;
export type ReportSelection = z.input<typeof selectionSchema>;
export type Scope = z.infer<typeof scope>;
export type EvaluationRound = EvaluationInput["evaluationRounds"][number];
export type PlannedExecution = EvaluationRound["plannedExecutions"][number];
export type Execution = EvaluationRound["executions"][number];
export type Segment = Execution["segments"][number];
export type Path = Segment["paths"][number];
export type Operation = Path["operations"][number];
export type Observation = Execution["observations"][number];
export type CheckResultObservation = Extract<
  Observation,
  { type: "check-result" }
>;
export type AxeNodeObservation = Extract<Observation, { type: "axe-node" }>;
export type Check = PlannedExecution["checks"][number];
export type PlannedAuditScope = PlannedExecution["auditScopes"][number];
export type AuditCapture = Execution["auditCaptures"][number];
export type Evidence = z.infer<typeof evidenceSchema>;
export interface GenerationInputs {
  evaluations: EvaluationInput;
  experiences: ExperienceCatalogue;
  issues: IssueAssociations;
  snapshots: IssueSnapshots;
}
