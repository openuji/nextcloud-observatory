/** What the Observatory needs to know about an evaluation, and the only place that validates it. */
import { z } from "zod";

const text = z.string().min(1);

const checkDeclarationSchema = z
  .strictObject({
    id: text,
    kind: z.literal("focus-restore"),
    invokingTransition: text,
    returningTransition: text,
  })
  .readonly();

const actionSchema = z.strictObject({ press: text, role: text, name: text }).readonly();

/** `input` is what actually performed the transition, not what the run asked for. */
const stepSchema = z
  .strictObject({
    id: text,
    transition: text,
    input: z.enum(["keyboard", "pointer"]),
    actions: z.array(actionSchema).readonly(),
  })
  .readonly();

const outcomeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("passed") }).readonly(),
  z.strictObject({ kind: z.literal("failed"), observed: text }).readonly(),
  z.strictObject({ kind: z.literal("unverifiable"), reason: text }).readonly(),
]);

const observationSchema = z
  .strictObject({ check: text, invokingStep: text, returningStep: text, outcome: outcomeSchema })
  .readonly();

const traceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("available"), url: z.url() }).readonly(),
  z.strictObject({ kind: z.literal("unavailable"), reason: text }).readonly(),
]);

const performed = {
  steps: z.array(stepSchema).readonly(),
  observations: z.array(observationSchema).readonly(),
  trace: traceSchema,
};

/** How far a run got is independent of what was observed on the way. */
const executionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("completed"), ...performed }).readonly(),
  z.strictObject({ kind: z.literal("interrupted"), reason: text, ...performed }).readonly(),
  z.strictObject({ kind: z.literal("not-started"), reason: text }).readonly(),
]);

const evaluationCaseSchema = z
  .strictObject({
    id: text,
    checks: z.array(checkDeclarationSchema).min(1).readonly(),
    execution: executionSchema,
  })
  .readonly()
  .superRefine((evaluationCase, context) => report(context, caseContradictions(evaluationCase)));

const roundSchema = z.strictObject({ id: text, finishedAt: z.iso.datetime() }).readonly();

export const evaluationSchema = z
  .strictObject({
    round: roundSchema,
    release: text,
    transitions: z.record(text, text).readonly(),
    cases: z.array(evaluationCaseSchema).min(1).readonly(),
  })
  .readonly()
  .superRefine((evaluation, context) => report(context, evaluationContradictions(evaluation)));

export const evidenceSchema = z
  .tuple([evaluationSchema], evaluationSchema)
  .readonly()
  .superRefine((evidence, context) => report(context, evidenceContradictions(evidence)));

export type CheckDeclaration = z.infer<typeof checkDeclarationSchema>;
export type Action = z.infer<typeof actionSchema>;
export type Step = z.infer<typeof stepSchema>;
export type Outcome = z.infer<typeof outcomeSchema>;
export type Observation = z.infer<typeof observationSchema>;
export type Trace = z.infer<typeof traceSchema>;
export type Execution = z.infer<typeof executionSchema>;
export type EvaluationCase = z.infer<typeof evaluationCaseSchema>;
export type Round = z.infer<typeof roundSchema>;
export type Evaluation = z.infer<typeof evaluationSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;

function report(context: z.RefinementCtx, contradictions: readonly string[]): void {
  for (const message of contradictions) context.addIssue({ code: "custom", message });
}

function repeated(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

function caseContradictions({ id, checks, execution }: EvaluationCase): string[] {
  const repeatedChecks = repeated(checks.map((check) => check.id)).map(
    (check) => `case "${id}" declares check "${check}" more than once`,
  );
  if (execution.kind === "not-started") return repeatedChecks;
  return [
    ...repeatedChecks,
    ...repeated(execution.steps.map((step) => step.id)).map(
      (step) => `case "${id}" performs step "${step}" more than once`,
    ),
    ...repeated(execution.observations.map((observation) => observation.check)).map(
      (check) => `case "${id}" observes check "${check}" more than once`,
    ),
    ...execution.observations.flatMap((observation) =>
      observationContradictions(observation, checks, execution.steps).map(
        (message) => `case "${id}", observation of "${observation.check}": ${message}`,
      ),
    ),
  ];
}

function observationContradictions(
  observation: Observation,
  checks: readonly CheckDeclaration[],
  steps: readonly Step[],
): string[] {
  const check = checks.find(({ id }) => id === observation.check);
  if (!check) return ["the check is not declared"];
  const invoking = steps.findIndex(({ id }) => id === observation.invokingStep);
  const returning = steps.findIndex(({ id }) => id === observation.returningStep);
  if (invoking < 0 || returning < 0) return ["it refers to a step that was not performed"];
  if (invoking >= returning) return ["the invoking step does not precede the returning step"];
  return steps[invoking]?.transition === check.invokingTransition &&
    steps[returning]?.transition === check.returningTransition
    ? []
    : ["its steps perform other transitions than the check declares"];
}

function evaluationContradictions({ cases, transitions }: Evaluation): string[] {
  const referenced = cases.flatMap(({ checks, execution }) => [
    ...checks.flatMap((check) => [check.invokingTransition, check.returningTransition]),
    ...(execution.kind === "not-started" ? [] : execution.steps.map((step) => step.transition)),
  ]);
  return [
    ...repeated(cases.map(({ id }) => id)).map((id) => `case "${id}" occurs more than once`),
    ...[...new Set(referenced)]
      .filter((transition) => !Object.hasOwn(transitions, transition))
      .map((transition) => `transition "${transition}" has no label`),
  ];
}

function evidenceContradictions(evidence: Evidence): string[] {
  const rounds = new Map(evidence.map(({ round }) => [round.id, round.finishedAt]));
  return [
    ...repeated(evidence.map(({ round, release }) => `round "${round.id}", release "${release}"`)).map(
      (evaluation) => `${evaluation} is evaluated more than once`,
    ),
    ...evidence
      .filter(({ round }) => rounds.get(round.id) !== round.finishedAt)
      .map(({ round }) => `round "${round.id}" has more than one finishing time`),
  ];
}
