import { canonical, byId, deduplicate, unique } from "./canonical.js";
import { evaluationSchema, experiencesSchema } from "./schema.js";
import type {
  Check,
  Cycle,
  EvaluationInput,
  Execution,
  ExperienceCatalogue,
  Method,
  Observation,
  Operation,
  Slot,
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

function canonicalRoles(
  roles: Readonly<Record<string, string>>,
  subjects: SubjectLookup,
) {
  return Object.fromEntries(
    Object.entries(roles).map(([role, id]) => [role, subjects.subjectId(id)]),
  );
}

function requireMethod(id: string, methods: ReadonlyMap<string, Method>) {
  const method = methods.get(id);
  if (!method) throw new Error(`Dangling method reference: ${id}`);
  return method;
}

function normalizePlannedSlot(
  slot: Readonly<Slot>,
  subjects: SubjectLookup,
  methods: ReadonlyMap<string, Method>,
): Slot {
  const operations = deduplicate(slot.operations, "planned operation")
    .sort(byId)
    .map((operation) => ({
      ...operation,
      subjectId: subjects.subjectId(operation.subjectId),
    }));
  const operationIds = new Set(operations.map((operation) => operation.id));
  const checks = deduplicate(slot.checks, "planned check")
    .sort(byId)
    .map((check) => {
      requireMethod(check.methodId, methods);
      const roles = canonicalRoles(check.roles, subjects);
      for (const ref of [
        check.atOperationId,
        ...check.targetOperationIds,
        ...Object.values(check.roleOperationIds),
      ])
        if (!operationIds.has(ref))
          throw new Error(`Dangling planned operation: ${ref}`);
      return { ...check, roles };
    });
  return { ...slot, operations, checks };
}

function normalizeOperation(
  operation: Readonly<Operation>,
  journeyId: string,
  planned: ReadonlyMap<string, Slot["operations"][number]>,
  subjects: SubjectLookup,
): Operation {
  const subjectId = subjects.subjectId(operation.subjectId);
  if (operation.planId) {
    const plan = planned.get(operation.planId);
    if (
      !plan ||
      plan.subjectId !== subjectId ||
      plan.journeyId !== journeyId ||
      plan.inScope !== operation.inScope
    )
      throw new Error(`Conflicting planned operation: ${operation.id}`);
  }
  const attempts = deduplicate(operation.attempts, "attempt").sort(byId);
  const attemptIds = new Set(attempts.map((attempt) => attempt.id));
  for (const attempt of attempts) {
    if (attempt.fallbackOf && !attemptIds.has(attempt.fallbackOf))
      throw new Error(`Dangling fallback: ${attempt.fallbackOf}`);
    if (attempt.fallbackOf === attempt.id)
      throw new Error(`Self-referencing fallback: ${attempt.id}`);
  }
  return { ...operation, subjectId, attempts };
}

function normalizeObservation(
  observation: Readonly<Observation>,
  subjects: SubjectLookup,
  methods: ReadonlyMap<string, Method>,
  operations: ReadonlyMap<string, Operation>,
  attemptIds: ReadonlySet<string>,
  checks: ReadonlyMap<string, Check>,
): Observation {
  const method = requireMethod(observation.methodId, methods);
  const obs = {
    ...observation,
    roles: canonicalRoles(observation.roles, subjects),
  };
  for (const ref of [
    ...obs.operationIds,
    obs.atOperationId,
    ...obs.targetOperationIds,
    ...Object.values(obs.roleOperationIds),
  ])
    if (!operations.has(ref))
      throw new Error(`Dangling observation operation: ${ref}`);
  for (const attemptId of Object.values(obs.roleAttemptIds ?? {}))
    if (!attemptIds.has(attemptId))
      throw new Error(`Dangling observation attempt: ${attemptId}`);
  for (const [role, attemptId] of Object.entries(obs.roleAttemptIds ?? {})) {
    const operation = operations.get(obs.roleOperationIds[role] ?? "");
    if (!operation?.attempts.some((attempt) => attempt.id === attemptId))
      throw new Error(
        `Attempt does not belong to semantic role: ${obs.id}/${role}`,
      );
  }
  if (method.kind === "focus-restoration")
    for (const role of ["invoking", "returning"]) {
      const operation = operations.get(obs.roleOperationIds[role] ?? "");
      if (
        obs.roles[role] &&
        operation &&
        obs.roles[role] !== operation.subjectId
      )
        throw new Error(
          `Semantic role conflicts with operation topology: ${obs.id}/${role}`,
        );
    }
  if (obs.checkId || obs.scanId) {
    const planned = checks.get((obs.checkId ?? obs.scanId)!);
    if (!planned || planned.methodId !== obs.methodId)
      throw new Error(`Dangling or conflicting observation check: ${obs.id}`);
    if (obs.scanId && planned.scope !== "scan")
      throw new Error(`Not a planned scan: ${obs.scanId}`);
    if (
      obs.checkId &&
      (canonical(planned.roles) !== canonical(obs.roles) ||
        canonical(planned.context ?? {}) !== canonical(obs.context ?? {}))
    )
      throw new Error(`Conflicting check semantics: ${obs.id}`);
  }
  return obs;
}

function normalizeExecution(
  execution: Readonly<Execution>,
  cycle: Readonly<Cycle>,
  slot: Readonly<Slot>,
  subjects: SubjectLookup,
  methods: ReadonlyMap<string, Method>,
): Execution {
  if (
    slot.releaseId !== execution.releaseId ||
    slot.testId !== execution.testId
  )
    throw new Error(`Execution scope conflicts with slot: ${execution.id}`);
  const planned = new Map(
    slot.operations.map((operation) => [operation.id, operation]),
  );
  const segments = deduplicate(execution.segments, "segment")
    .sort(byId)
    .map((segment) => {
      if (
        segment.touchpoint !== cycle.scope.touchpoint &&
        segment.paths.some((path) =>
          path.operations.some((operation) => operation.inScope),
        )
      )
        throw new Error(
          `In-scope segment conflicts with cycle touchpoint: ${segment.id}`,
        );
      const paths = deduplicate(segment.paths, "path")
        .sort(byId)
        .map((path) => ({
          ...path,
          operations: deduplicate(path.operations, "operation").map(
            (operation) =>
              normalizeOperation(
                operation,
                segment.journeyId,
                planned,
                subjects,
              ),
          ),
        }));
      return { ...segment, paths };
    });
  const localOperations = new Map(
    segments.flatMap((segment) =>
      segment.paths.flatMap((path) =>
        path.operations.map((operation) => [operation.id, operation] as const),
      ),
    ),
  );
  const attemptIds = new Set(
    [...localOperations.values()].flatMap((operation) =>
      operation.attempts.map((attempt) => attempt.id),
    ),
  );
  const checks = new Map(slot.checks.map((check) => [check.id, check]));
  const observations = deduplicate(execution.observations, "observation")
    .sort(byId)
    .map((obs) =>
      normalizeObservation(
        obs,
        subjects,
        methods,
        localOperations,
        attemptIds,
        checks,
      ),
    );
  return { ...execution, segments, observations };
}

function normalizeCycles(
  evaluations: Readonly<EvaluationInput>,
  subjects: SubjectLookup,
  methods: ReadonlyMap<string, Method>,
): Cycle[] {
  const releaseIds = new Set(evaluations.releases.map((release) => release.id));
  return deduplicate(evaluations.cycles, "cycle").map((cycle) => {
    if (
      cycle.finishedAt &&
      Date.parse(cycle.finishedAt) < Date.parse(cycle.startedAt)
    )
      throw new Error(`Cycle ends before it starts: ${cycle.id}`);
    const slots = deduplicate(cycle.slots, "slot")
      .sort(byId)
      .map((slot) => {
        if (!releaseIds.has(slot.releaseId))
          throw new Error(`Dangling release: ${slot.releaseId}`);
        return normalizePlannedSlot(slot, subjects, methods);
      });
    const slotsById = new Map(slots.map((slot) => [slot.id, slot]));
    const executions = deduplicate(cycle.executions, "execution")
      .sort(byId)
      .map((execution) => {
        const slot = slotsById.get(execution.slotId);
        if (!slot) throw new Error(`Dangling slot: ${execution.slotId}`);
        return normalizeExecution(execution, cycle, slot, subjects, methods);
      });
    return { ...cycle, slots, executions };
  });
}

/** Validate every supplied cycle, including facts outside the reporting selection. */
function validateIdentities(cycles: readonly Cycle[]) {
  const identities = new Map<string, string>();
  const register = (id: string, value: unknown) => {
    const encoded = canonical(value);
    if (identities.has(id) && identities.get(id) !== encoded)
      throw new Error(`Conflicting immutable identity: ${id}`);
    identities.set(id, encoded);
  };
  for (const cycle of cycles) {
    for (const slot of cycle.slots) {
      for (const operation of slot.operations)
        register(operation.id, {
          cycleId: cycle.id,
          slotId: slot.id,
          ...operation,
        });
      for (const check of slot.checks) {
        register(check.id, { cycleId: cycle.id, slotId: slot.id, ...check });
      }
      register(slot.id, { cycleId: cycle.id, ...slot });
    }
    for (const execution of cycle.executions) {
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
      for (const obs of execution.observations)
        register(obs.id, { executionId: execution.id, ...obs });
      register(execution.id, { cycleId: cycle.id, ...execution });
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
      (keys.has(alias.candidateKey) &&
        keys.get(alias.candidateKey) !== alias.id) ||
      (ids.has(alias.id) && keys.get(alias.candidateKey) !== alias.id)
    )
      throw new Error("Conflicting finding alias");
    keys.set(alias.candidateKey, alias.id);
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
  const methodRecords = deduplicate(parsed.methods, "method").sort(byId);
  const methods: ReadonlyMap<string, Method> = new Map(
    methodRecords.map((method) => [method.id, method]),
  );
  const cycles = normalizeCycles({ ...parsed, releases }, subjects, methods);
  const evaluations = {
    ...parsed,
    releases,
    evidenceAssets,
    methods: methodRecords,
    subjects: [...subjects.subjects.values()],
    cycles,
  };
  validateIdentities(cycles);
  const aliasKeys = validateFindingAliases(parsed.findingAliases);
  return { evaluations, methods, subjects, aliasKeys };
}

export type ExperienceMembership = Readonly<
  ReturnType<typeof resolveExperienceMembership>
>;
export type ExperienceLookup = ExperienceMembership["experienceIds"];

export function actualModalities(
  obs: Pick<Observation, "roleOperationIds" | "roleAttemptIds">,
  operations: ReadonlyMap<string, OperationContext>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(obs.roleOperationIds).flatMap(([role, id]) => {
      const op = operations.get(id)?.operation;
      if (!op || op.outcome === "not-executed") return [];
      const attemptId = obs.roleAttemptIds?.[role];
      const attempt = attemptId
        ? op.attempts.find((a) => a.id === attemptId)
        : op.attempts.length === 1
          ? op.attempts[0]
          : undefined;
      const modality =
        attempt?.outcome === "not-executed"
          ? undefined
          : attemptId
            ? attempt?.modalityId
            : (op.modalityId ?? attempt?.modalityId);
      return modality ? [[role, modality]] : [];
    }),
  );
}

export function actualCheckOperations(
  check: Readonly<Check>,
  operationsByPlan: ReadonlyMap<
    string,
    readonly OperationContext[]
  > = new Map(),
) {
  const resolve = (planId: string) => {
    const matches = operationsByPlan.get(planId) ?? [];
    return matches.length === 1 ? matches[0] : undefined;
  };
  return {
    checkpoint: resolve(check.atOperationId),
    targets: check.targetOperationIds.map(resolve),
    roleOperationIds: Object.fromEntries(
      Object.entries(check.roleOperationIds).flatMap(([role, id]) => {
        const match = resolve(id);
        return match ? [[role, match.operation.id]] : [];
      }),
    ),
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
