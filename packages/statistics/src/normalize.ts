import { focusRestoreCheckKind } from "./correlation.js";
import { canonical, byId, deduplicate, unique } from "./canonical.js";
import { evaluationSchema, experiencesSchema } from "./schema.js";
import type {
  Check,
  EvaluationRound,
  EvaluationInput,
  Execution,
  ExperienceCatalogue,
  Observation,
  Operation,
  PlannedAuditScope,
  AuditCapture,
  PlannedExecution,
} from "./schema.js";
import type { ActualOutcome, OperationContext } from "./types.js";

type Subject = EvaluationInput["subjects"][number];

/** Resolve aliases before expanding the explicit model-owned membership graph. */
export function resolveSubjects(evaluations: Readonly<EvaluationInput>) {
  const aliases = new Map<string, string>();
  for (const alias of evaluations.subjectAliases) {
    if (aliases.has(alias.from) && aliases.get(alias.from) !== alias.to)
      throw new Error(`Conflicting subject alias: ${alias.from}`);
    aliases.set(alias.from, alias.to);
  }
  const originals = deduplicate(evaluations.subjects, "subject").sort(byId);
  const subjectsById = new Map(
    originals.map((subject) => [subject.id, subject]),
  );
  const subjectId = (original: string): string => {
    let id = original;
    const visited = new Set<string>();
    while (aliases.has(id)) {
      if (visited.has(id)) throw new Error(`Cyclic subject alias: ${id}`);
      visited.add(id);
      id = aliases.get(id)!;
    }
    if (!subjectsById.has(id))
      throw new Error(`Dangling subject reference: ${original}`);
    return id;
  };
  for (const alias of evaluations.subjectAliases) subjectId(alias.from);
  const normalized = originals.map((subject) => ({
    ...subject,
    ...(subject.members
      ? { members: unique(subject.members.map(subjectId)) }
      : {}),
  }));
  const subjects: ReadonlyMap<string, Subject> = new Map(
    normalized.map((s) => [s.id, s]),
  );
  const expand = (
    id: string,
    visited: ReadonlySet<string> = new Set(),
  ): string[] => {
    id = subjectId(id);
    if (visited.has(id)) throw new Error(`Cyclic subject membership: ${id}`);
    const next = new Set([...visited, id]);
    return [
      id,
      ...(subjects.get(id)!.members ?? []).flatMap((member) =>
        expand(member, next),
      ),
    ];
  };
  const members: ReadonlyMap<string, readonly string[]> = new Map(
    normalized.map((subject) => [subject.id, expand(subject.id)]),
  );
  return { subjects, subjectId, members };
}
export type SubjectLookup = ReturnType<typeof resolveSubjects>;

export function resolveExperienceMembership(
  raw: Readonly<ExperienceCatalogue>,
  subjects: SubjectLookup,
) {
  const catalogue = experiencesSchema.parse(raw);
  const experiences = deduplicate(catalogue.experiences, "experience").map(
    (experience) => ({
      ...experience,
      subjects: unique(
        experience.subjects.flatMap((id) => [
          ...subjects.members.get(subjects.subjectId(id))!,
        ]),
      ),
    }),
  );
  const memberships = experiences.flatMap((experience) =>
    experience.subjects.map((subjectId) => ({
      subjectId,
      experienceId: experience.id,
    })),
  );
  const bySubject = Map.groupBy(
    memberships,
    (membership) => membership.subjectId,
  );
  const experienceIds = (ids: readonly string[]): string[] =>
    unique(
      ids.flatMap((id) =>
        (bySubject.get(subjects.subjectId(id)) ?? []).map(
          (m) => m.experienceId,
        ),
      ),
    );
  return { catalogue: { ...catalogue, experiences }, experienceIds };
}

function canonicalCheck(
  check: Readonly<Check>,
  subjects: SubjectLookup,
): Check {
  if (check.checkKind !== focusRestoreCheckKind) return { ...check };
  const invoking =
    check.invokingTransitionId ?? check.source?.references?.targetEdge;
  const returning =
    check.returningTransitionId ?? check.source?.references?.afterEdge;
  return {
    ...check,
    ...(typeof invoking === "string"
      ? { invokingTransitionId: subjects.subjectId(invoking) }
      : {}),
    ...(typeof returning === "string"
      ? { returningTransitionId: subjects.subjectId(returning) }
      : {}),
  };
}
function normalizePlannedExecution(
  plan: Readonly<PlannedExecution>,
  subjects: SubjectLookup,
): PlannedExecution {
  const operations = deduplicate(plan.operations, "planned operation")
    .sort(byId)
    .map((operation) => ({
      ...operation,
      subjectId: subjects.subjectId(operation.subjectId),
    }));
  const byOperation = new Map(
    operations.map((operation) => [operation.id, operation]),
  );
  const checks = deduplicate(plan.checks, "planned check")
    .sort(byId)
    .map((raw) => {
      const check = canonicalCheck(raw, subjects);
      for (const ref of [
        check.checkpointOperationId,
        check.targetOperationId,
        check.returningOperationId,
      ].filter((v): v is string => !!v))
        if (!byOperation.has(ref))
          throw new Error(`Dangling planned operation: ${ref}`);
      if (byOperation.get(check.checkpointOperationId)!.kind !== "state")
        throw new Error(`Plan check checkpoint must be a state: ${check.id}`);
      if (check.checkKind === focusRestoreCheckKind) {
        for (const [operationId, transitionId] of [
          [check.targetOperationId, check.invokingTransitionId],
          [check.returningOperationId, check.returningTransitionId],
        ]) {
          const operation = operationId
            ? byOperation.get(operationId)
            : undefined;
          if (
            operation &&
            (operation.kind !== "transition" ||
              (transitionId && operation.subjectId !== transitionId))
          )
            throw new Error(
              `Semantic transition conflicts with planned operation: ${check.id}`,
            );
        }
        for (const [value, reference] of [
          [check.invokingTransitionId, check.source?.references?.targetEdge],
          [check.returningTransitionId, check.source?.references?.afterEdge],
        ])
          if (
            value &&
            typeof reference === "string" &&
            value !== subjects.subjectId(reference)
          )
            throw new Error(`Conflicting check source semantics: ${check.id}`);
      }
      return check;
    });
  const auditScopes = deduplicate(plan.auditScopes, "planned audit scope")
    .sort(byId)
    .map((scope) => {
      if (scope.syntheticTargetRuleId && !scope.synthetic)
        throw new Error(
          "Target-level audit planning must be explicitly synthetic",
        );
      for (const ref of scope.operationIds)
        if (!byOperation.has(ref))
          throw new Error(`Dangling planned audit operation: ${ref}`);
      return {
        ...scope,
        operationIds: unique(scope.operationIds),
        controlIds: unique(scope.controlIds.map(subjects.subjectId)),
      };
    });
  return { ...plan, operations, checks, auditScopes };
}
function normalizeOperation(
  operation: Readonly<Operation>,
  journeyId: string,
  planned: ReadonlyMap<string, PlannedExecution["operations"][number]>,
  subjects: SubjectLookup,
): Operation {
  const subjectId = subjects.subjectId(operation.subjectId);
  if (operation.planId) {
    const plan = planned.get(operation.planId);
    if (
      !plan ||
      plan.subjectId !== subjectId ||
      plan.journeyId !== journeyId ||
      plan.inScope !== operation.inScope ||
      plan.kind !== operation.kind
    )
      throw new Error(`Conflicting planned operation: ${operation.id}`);
  }
  const attempts = deduplicate(operation.attempts, "attempt").sort(byId);
  const byAttempt = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  for (const attempt of attempts) {
    if (attempt.fallbackOf && !byAttempt.has(attempt.fallbackOf))
      throw new Error(`Dangling fallback: ${attempt.fallbackOf}`);
    let next = attempt.fallbackOf;
    const visited = new Set([attempt.id]);
    while (next) {
      if (visited.has(next)) throw new Error(`Cyclic fallback: ${attempt.id}`);
      visited.add(next);
      next = byAttempt.get(next)?.fallbackOf;
    }
  }
  return { ...operation, subjectId, attempts };
}
export function observationOperationIds(obs: Readonly<Observation>): string[] {
  return unique(
    [
      ...obs.operationIds,
      obs.checkpointOperationId,
      ...(obs.type === "check-result"
        ? [
            obs.targetOperationId,
            obs.invokingOperationId,
            obs.returningOperationId,
          ]
        : [obs.controlOperationId]),
    ].filter((v): v is string => !!v),
  );
}
function normalizeObservation(
  raw: Readonly<Observation>,
  execution: Readonly<Execution>,
  subjects: SubjectLookup,
  operations: ReadonlyMap<string, Operation>,
  pathIds: ReadonlyMap<string, string>,
  checks: ReadonlyMap<string, Check>,
): Observation {
  for (const ref of observationOperationIds(raw))
    if (!operations.has(ref))
      throw new Error(`Dangling observation operation: ${ref}`);
  if (raw.type === "axe-node") {
    const controlId = raw.controlId
      ? subjects.subjectId(raw.controlId)
      : undefined;
    return { ...raw, ...(controlId ? { controlId } : {}) };
  }
  const check = checks.get(raw.checkId);
  if (!check || check.checkKind !== raw.checkKind)
    throw new Error(`Dangling or conflicting observation check: ${raw.id}`);
  if (
    execution.checkObservers &&
    execution.checkObservers[check.id] !== raw.observerId
  )
    throw new Error(`Unauthorized check observer: ${raw.id}`);
  if (
    raw.rawResult &&
    (raw.rawResult.status === "passed"
      ? raw.outcome !== "passed"
      : !["failed", "unverifiable"].includes(raw.outcome))
  )
    throw new Error(
      `Normalized verdict conflicts with raw check result: ${raw.id}`,
    );
  if (
    raw.rawResult &&
    (raw.rawResult.checkId !== (check.source?.id ?? check.id) ||
      raw.rawResult.executionId !== (raw.source?.executionId ?? execution.id))
  )
    throw new Error(`Conflicting source result association: ${raw.id}`);
  const matches = (
    actualId: string | undefined,
    plannedId: string | undefined,
  ) =>
    !!actualId &&
    !!plannedId &&
    (operations.get(actualId)?.planId ?? actualId) === plannedId;
  if (!matches(raw.checkpointOperationId, check.checkpointOperationId))
    throw new Error(`Conflicting check checkpoint: ${raw.id}`);
  if (
    raw.targetOperationId &&
    !matches(raw.targetOperationId, check.targetOperationId)
  )
    throw new Error(`Conflicting check target: ${raw.id}`);
  if (check.checkKind !== focusRestoreCheckKind)
    return { ...raw, checkLabel: check.label, checkSource: check.source };
  const invokingTransitionId = check.invokingTransitionId;
  const returningTransitionId = check.returningTransitionId;
  for (const [value, planned] of [
    [raw.invokingTransitionId, invokingTransitionId],
    [raw.returningTransitionId, returningTransitionId],
  ])
    if (value && subjects.subjectId(value) !== planned)
      throw new Error(`Conflicting check semantics: ${raw.id}`);
  const targetMatches = [...operations.values()].filter(
    (op) => (op.planId ?? op.id) === check.targetOperationId,
  );
  const invokingOperationId =
    raw.invokingOperationId ??
    (targetMatches.length === 1 ? targetMatches[0]!.id : undefined);
  if (
    invokingOperationId &&
    !matches(invokingOperationId, check.targetOperationId)
  )
    throw new Error(`Conflicting invoking operation: ${raw.id}`);
  const returnMatches = check.returningOperationId
    ? [...operations.values()].filter(
        (op) => (op.planId ?? op.id) === check.returningOperationId,
      )
    : [];
  const returningOperationId =
    raw.returningOperationId ??
    (returnMatches.length === 1 ? returnMatches[0]!.id : undefined);
  if (
    returningOperationId &&
    check.returningOperationId &&
    !matches(returningOperationId, check.returningOperationId)
  )
    throw new Error(`Conflicting returning operation: ${raw.id}`);
  for (const [operationId, transitionId, attemptId] of [
    [invokingOperationId, invokingTransitionId, raw.invokingAttemptId],
    [returningOperationId, returningTransitionId, raw.returningAttemptId],
  ]) {
    const operation = operationId ? operations.get(operationId) : undefined;
    if (
      operation &&
      (operation.kind !== "transition" ||
        (transitionId && operation.subjectId !== transitionId))
    )
      throw new Error(
        `Semantic transition conflicts with operation topology: ${raw.id}`,
      );
    if (
      operation &&
      pathIds.get(operation.id) !== pathIds.get(raw.checkpointOperationId)
    )
      throw new Error(`Check occurrence crosses path boundary: ${raw.id}`);
    for (const boundary of ["sessionInstance", "proposalIndex"]) {
      const checkpointBoundary = operations.get(raw.checkpointOperationId)
        ?.source?.references?.[boundary];
      const operationBoundary = operation?.source?.references?.[boundary];
      if (
        operation &&
        checkpointBoundary !== undefined &&
        operationBoundary !== undefined &&
        operationBoundary !== checkpointBoundary
      )
        throw new Error(
          `Check occurrence crosses ${boundary === "sessionInstance" ? "session" : "proposal"} boundary: ${raw.id}`,
        );
    }
    if (
      attemptId &&
      !operation?.attempts.some((attempt) => attempt.id === attemptId)
    )
      throw new Error(`Attempt does not belong to transition: ${raw.id}`);
  }
  return {
    ...raw,
    checkLabel: check.label,
    checkSource: check.source,
    invokingTransitionId,
    returningTransitionId,
    invokingOperationId,
    returningOperationId,
  };
}
function deduplicateSourceObservations(
  observations: Observation[],
  executionId: string,
): Observation[] {
  const found = new Map<string, Observation>();
  for (const obs of observations.sort(byId)) {
    const key =
      obs.type === "check-result"
        ? canonical([obs.checkId, executionId])
        : canonical([
            executionId,
            obs.observerId,
            obs.auditId,
            obs.scanId,
            obs.category,
            obs.ruleId,
            obs.nodeIndex,
          ]);
    const previous = found.get(key);
    if (
      previous &&
      canonical({ ...previous, id: undefined }) !==
        canonical({ ...obs, id: undefined })
    )
      throw new Error(`Conflicting source result identity: ${key}`);
    if (!previous) found.set(key, obs);
  }
  return [...found.values()];
}
function normalizeExecution(
  execution: Readonly<Execution>,
  round: Readonly<EvaluationRound>,
  plan: Readonly<PlannedExecution>,
  subjects: SubjectLookup,
): Execution {
  if (
    plan.releaseId !== execution.releaseId ||
    plan.testId !== execution.testId
  )
    throw new Error(
      `Execution scope conflicts with planned execution: ${execution.id}`,
    );
  const planned = new Map(plan.operations.map((op) => [op.id, op]));
  const segments = deduplicate(execution.segments, "segment")
    .sort(byId)
    .map((segment) => {
      if (
        segment.touchpoint !== round.scope.touchpoint &&
        segment.paths.some((path) => path.operations.some((op) => op.inScope))
      )
        throw new Error(
          `In-scope segment conflicts with round touchpoint: ${segment.id}`,
        );
      return {
        ...segment,
        paths: deduplicate(segment.paths, "path")
          .sort(byId)
          .map((path) => ({
            ...path,
            operations: deduplicate(path.operations, "operation").map((op) =>
              normalizeOperation(op, segment.journeyId, planned, subjects),
            ),
          })),
      };
    });
  const paths = segments.flatMap((segment) => segment.paths);
  const operations = new Map(
    paths.flatMap((path) => path.operations.map((op) => [op.id, op] as const)),
  );
  const pathIds = new Map(
    paths.flatMap((path) =>
      path.operations.map((op) => [op.id, path.id] as const),
    ),
  );
  const checks = new Map(plan.checks.map((check) => [check.id, check]));
  if (execution.checkObservers)
    for (const checkId of Object.keys(execution.checkObservers))
      if (!checks.has(checkId))
        throw new Error(`Dangling responsible check: ${checkId}`);
  const auditCaptures = deduplicate(execution.auditCaptures, "audit capture")
    .sort(byId)
    .map((capture) => {
      const operation = operations.get(capture.operationId);
      if (!operation)
        throw new Error(`Dangling audit operation: ${capture.operationId}`);
      if (capture.scopeId) {
        const scope = plan.auditScopes.find(
          (scope) => scope.id === capture.scopeId,
        );
        if (
          !scope ||
          !scope.operationIds.includes(operation.planId ?? operation.id)
        )
          throw new Error(`Conflicting audit scope: ${capture.id}`);
      }
      if (
        capture.status === "completed" &&
        operation.outcome === "not-executed"
      )
        throw new Error(
          `Audit capture checkpoint was not reached: ${capture.id}`,
        );
      return {
        ...capture,
        plannedOperationId: operation.planId ?? operation.id,
      };
    });
  for (const obs of execution.observations) {
    if (obs.type !== "axe-node" || !auditCaptures.length) continue;
    const matching = auditCaptures.filter(
      (capture) => capture.auditId === obs.auditId,
    );
    if (
      !matching.some(
        (capture) =>
          capture.status === "completed" &&
          capture.observerId === obs.observerId &&
          capture.operationId === obs.checkpointOperationId,
      )
    )
      throw new Error(`Conflicting audit node provenance: ${obs.id}`);
  }
  const observations = deduplicateSourceObservations(
    deduplicate(execution.observations, "observation").map((obs) =>
      normalizeObservation(
        obs,
        execution,
        subjects,
        operations,
        pathIds,
        checks,
      ),
    ),
    execution.id,
  );
  return { ...execution, segments, auditCaptures, observations };
}
function normalizeRounds(
  evaluations: Readonly<EvaluationInput>,
  subjects: SubjectLookup,
): EvaluationRound[] {
  const releaseIds = new Set(evaluations.releases.map((release) => release.id));
  return deduplicate(evaluations.evaluationRounds, "evaluation round").map(
    (round) => {
      if (
        round.finishedAt &&
        Date.parse(round.finishedAt) < Date.parse(round.startedAt)
      )
        throw new Error(`Round ends before it starts: ${round.id}`);
      const plannedExecutions = deduplicate(
        round.plannedExecutions,
        "planned execution",
      )
        .sort(byId)
        .map((plan) => {
          if (!releaseIds.has(plan.releaseId))
            throw new Error(`Dangling release: ${plan.releaseId}`);
          return normalizePlannedExecution(plan, subjects);
        });
      const plans = new Map(plannedExecutions.map((plan) => [plan.id, plan]));
      const executions = deduplicate(round.executions, "execution")
        .sort(byId)
        .map((execution) => {
          const plan = plans.get(execution.plannedExecutionId);
          if (!plan)
            throw new Error(
              `Dangling planned execution: ${execution.plannedExecutionId}`,
            );
          return normalizeExecution(execution, round, plan, subjects);
        });
      return { ...round, plannedExecutions, executions };
    },
  );
}

/** Validate every supplied round, including facts outside the reporting selection. */
function validateIdentities(evaluationRounds: readonly EvaluationRound[]) {
  const identities = new Map<string, string>();
  const register = (id: string, value: unknown) => {
    const encoded = canonical(value);
    if (identities.has(id) && identities.get(id) !== encoded)
      throw new Error(`Conflicting immutable identity: ${id}`);
    identities.set(id, encoded);
  };
  for (const round of evaluationRounds) {
    for (const plannedExecution of round.plannedExecutions) {
      for (const operation of plannedExecution.operations)
        register(operation.id, {
          evaluationRoundId: round.id,
          plannedExecutionId: plannedExecution.id,
          ...operation,
        });
      for (const check of plannedExecution.checks) {
        register(check.id, {
          evaluationRoundId: round.id,
          plannedExecutionId: plannedExecution.id,
          ...check,
        });
      }
      for (const scope of plannedExecution.auditScopes)
        register(scope.id, {
          evaluationRoundId: round.id,
          plannedExecutionId: plannedExecution.id,
          ...scope,
        });
      register(plannedExecution.id, {
        evaluationRoundId: round.id,
        ...plannedExecution,
      });
    }
    for (const execution of round.executions) {
      for (const segment of execution.segments) {
        for (const path of segment.paths) {
          for (const operation of path.operations) {
            for (const attempt of operation.attempts)
              register(attempt.id, { operationId: operation.id, ...attempt });
            register(operation.id, {
              executionId: execution.id,
              pathId: path.id,
              ...operation,
            });
          }
          register(path.id, {
            executionId: execution.id,
            segmentId: segment.id,
            ...path,
          });
        }
        register(segment.id, { executionId: execution.id, ...segment });
      }
      for (const capture of execution.auditCaptures)
        register(capture.id, { executionId: execution.id, ...capture });
      for (const obs of execution.observations)
        register(obs.id, { executionId: execution.id, ...obs });
      register(execution.id, { evaluationRoundId: round.id, ...execution });
    }
  }
}

function validateFindingAliases(
  aliases: Readonly<EvaluationInput["findingAliases"]>,
): ReadonlyMap<string, string> {
  const keys = new Map<string, string>();
  const ids = new Set<string>();
  for (const alias of aliases) {
    if (
      (keys.has(alias.findingSubjectKey) &&
        keys.get(alias.findingSubjectKey) !== alias.id) ||
      (ids.has(alias.id) && keys.get(alias.findingSubjectKey) !== alias.id)
    )
      throw new Error("Conflicting finding alias");
    keys.set(alias.findingSubjectKey, alias.id);
    ids.add(alias.id);
  }
  return keys;
}

export function normalizeEvaluation(raw: Readonly<EvaluationInput>) {
  const parsed = evaluationSchema.parse(raw);
  const subjects = resolveSubjects(parsed);
  const releases = deduplicate(parsed.releases, "release");
  const evidenceAssets = deduplicate(
    parsed.evidenceAssets.map((asset) => ({ ...asset, id: asset.href })),
    "evidence asset",
  ).map(({ id: _id, ...asset }) => asset);
  const evaluationRounds = normalizeRounds({ ...parsed, releases }, subjects);
  const evaluations = {
    ...parsed,
    releases,
    evidenceAssets,
    subjects: [...subjects.subjects.values()],
    evaluationRounds,
  };
  validateIdentities(evaluationRounds);
  return {
    evaluations,
    subjects,
    aliasKeys: validateFindingAliases(parsed.findingAliases),
  };
}
export type ExperienceMembership = Readonly<
  ReturnType<typeof resolveExperienceMembership>
>;
export type ExperienceLookup = ExperienceMembership["experienceIds"];

/** An explicitly selected attempt owns its modality. Mixed attempts never collapse to a default. */
function actualModality(
  operation: Operation | undefined,
  attemptId?: string,
): string | undefined {
  if (!operation || operation.outcome === "not-executed") return;
  if (attemptId) {
    const attempt = operation.attempts.find((a) => a.id === attemptId);
    return attempt && attempt.outcome !== "not-executed"
      ? attempt.modalityId
      : undefined;
  }
  const attempts = operation.attempts.filter(
    (a) => a.outcome !== "not-executed",
  );
  const modalities = unique(
    attempts.flatMap((a) => (a.modalityId ? [a.modalityId] : [])),
  );
  if (modalities.length > 1 || attempts.some((a) => !a.modalityId)) return;
  if (
    operation.modalityId &&
    modalities.length &&
    operation.modalityId !== modalities[0]
  )
    return;
  return (
    operation.modalityId ??
    (attempts.length === 1 ? attempts[0]?.modalityId : undefined)
  );
}
export function actualModalities(
  obs: {
    readonly invokingOperationId?: string;
    readonly returningOperationId?: string;
    readonly invokingAttemptId?: string;
    readonly returningAttemptId?: string;
  },
  operations: ReadonlyMap<string, OperationContext>,
) {
  return {
    invokingModalityId: actualModality(
      operations.get(obs.invokingOperationId ?? "")?.operation,
      obs.invokingAttemptId,
    ),
    returningModalityId: actualModality(
      operations.get(obs.returningOperationId ?? "")?.operation,
      obs.returningAttemptId,
    ),
  };
}
export function actualCheckOperations(
  check: Readonly<Check>,
  operationsByPlan: ReadonlyMap<
    string,
    readonly OperationContext[]
  > = new Map(),
) {
  const resolve = (id?: string) => {
    const matches = id ? (operationsByPlan.get(id) ?? []) : [];
    return matches.length === 1 ? matches[0] : undefined;
  };
  const checkpoint = resolve(check.checkpointOperationId);
  const invoking = resolve(check.targetOperationId);
  const returning = resolve(check.returningOperationId);
  return {
    checkpoint,
    invoking,
    returning,
    invokingOperationId: invoking?.operation.id,
    returningOperationId: returning?.operation.id,
  };
}
export const actualOutcomes: ReadonlySet<string> = new Set([
  "passed",
  "failed",
  "unverifiable",
  "not-applicable",
]);
export const usableOutcomes: ReadonlySet<string> = new Set([
  "passed",
  "failed",
]);
export function isActualOutcome(value: string): value is ActualOutcome {
  return actualOutcomes.has(value);
}

/** Each declared checkpoint must have a completed capture; capture success is no target verdict. */
export function isAuditScopeComplete(
  scope: Readonly<PlannedAuditScope>,
  captures: readonly AuditCapture[],
): boolean {
  return scope.operationIds.every((operationId) =>
    captures.some(
      (capture) =>
        capture.scopeId === scope.id &&
        capture.status === "completed" &&
        capture.plannedOperationId === operationId,
    ),
  );
}
