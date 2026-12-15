import { canonical, byId, deduplicate, unique } from "./canonical.js";
import {
  evaluationSchema,
  experiencesSchema,
  issuesSchema,
  snapshotsSchema,
} from "./schema.js";
import type {
  Check,
  EvaluationInput,
  GenerationInputs,
  Observation,
  Operation,
} from "./schema.js";
import type { ActualOutcome, OperationContext } from "./types.js";

export function prepare(raw: GenerationInputs) {
  const evaluations = evaluationSchema.parse(raw.evaluations);
  const experiences = experiencesSchema.parse(raw.experiences);
  const issues = issuesSchema.parse(raw.issues);
  const snapshots = snapshotsSchema.parse(raw.snapshots);
  const aliases = new Map<string, string>();
  for (const alias of evaluations.subjectAliases) {
    if (aliases.has(alias.from) && aliases.get(alias.from) !== alias.to)
      throw new Error(`Conflicting subject alias: ${alias.from}`);
    aliases.set(alias.from, alias.to);
  }
  const resolveSubject = (id: string): string => {
    const visited = new Set<string>();
    while (aliases.has(id)) {
      if (visited.has(id)) throw new Error(`Cyclic subject alias: ${id}`);
      visited.add(id);
      id = aliases.get(id)!;
    }
    return id;
  };
  evaluations.subjects = deduplicate(evaluations.subjects, "subject").sort(
    byId,
  );
  const subjects = new Map(evaluations.subjects.map((s) => [s.id, s]));
  const subject = (id: string): string => {
    const resolved = resolveSubject(id);
    if (!subjects.has(resolved))
      throw new Error(`Dangling subject reference: ${id}`);
    return resolved;
  };
  for (const alias of evaluations.subjectAliases) subject(alias.from);
  const canonicalRoles = (roles: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(roles).map(([role, id]) => [role, subject(id)]),
    );
  for (const s of evaluations.subjects)
    if (s.members) s.members = unique(s.members.map(subject));
  // Membership expansion must be explicit, finite and model-owned.
  const expand = (id: string, visited = new Set<string>()): string[] => {
    id = subject(id);
    if (visited.has(id)) throw new Error(`Cyclic subject membership: ${id}`);
    const next = new Set([...visited, id]);
    return [
      id,
      ...(subjects.get(id)!.members ?? []).flatMap((member) =>
        expand(member, next),
      ),
    ];
  };
  for (const s of subjects.values()) expand(s.id);
  experiences.experiences = deduplicate(experiences.experiences, "experience");
  for (const e of experiences.experiences)
    e.subjects = unique(e.subjects.flatMap((s) => expand(s)));
  const experienceIds = (ids: string[]): string[] => {
    const set = new Set(ids.map(subject));
    return unique(
      experiences.experiences
        .filter((e) => e.subjects.some((s) => set.has(s)))
        .map((e) => e.id),
    );
  };

  evaluations.releases = deduplicate(evaluations.releases, "release");
  evaluations.evidenceAssets = deduplicate(
    evaluations.evidenceAssets.map((asset) => ({ ...asset, id: asset.href })),
    "evidence asset",
  ).map(({ id: _id, ...asset }) => asset);
  evaluations.methods = deduplicate(evaluations.methods, "method").sort(byId);
  evaluations.cycles = deduplicate(evaluations.cycles, "cycle");
  const methods = new Map(evaluations.methods.map((m) => [m.id, m]));
  const method = (id: string) => {
    if (!methods.has(id)) throw new Error(`Dangling method reference: ${id}`);
  };
  const operations = new Map<string, OperationContext>();
  const checks = new Map<string, Check>();
  const identities = new Map<string, string>();
  const register = (id: string, value: unknown) => {
    const encoded = canonical(value);
    if (identities.has(id) && identities.get(id) !== encoded)
      throw new Error(`Conflicting immutable identity: ${id}`);
    identities.set(id, encoded);
  };
  for (const cycle of evaluations.cycles) {
    if (
      cycle.finishedAt &&
      Date.parse(cycle.finishedAt) < Date.parse(cycle.startedAt)
    )
      throw new Error(`Cycle ends before it starts: ${cycle.id}`);
    cycle.slots = deduplicate(cycle.slots, "slot").sort(byId);
    cycle.executions = deduplicate(cycle.executions, "execution").sort(byId);
    for (const slot of cycle.slots) {
      if (!evaluations.releases.some((r) => r.id === slot.releaseId))
        throw new Error(`Dangling release: ${slot.releaseId}`);
      slot.operations = deduplicate(slot.operations, "planned operation").sort(
        byId,
      );
      slot.checks = deduplicate(slot.checks, "planned check").sort(byId);
      for (const op of slot.operations) {
        op.subjectId = subject(op.subjectId);
        register(op.id, { cycleId: cycle.id, slotId: slot.id, ...op });
      }
      for (const check of slot.checks) {
        method(check.methodId);
        check.roles = canonicalRoles(check.roles);
        for (const ref of [
          check.atOperationId,
          ...check.targetOperationIds,
          ...Object.values(check.roleOperationIds),
        ]) {
          if (!slot.operations.some((o) => o.id === ref))
            throw new Error(`Dangling planned operation: ${ref}`);
        }
        register(check.id, { cycleId: cycle.id, slotId: slot.id, ...check });
        checks.set(check.id, check);
      }
      register(slot.id, { cycleId: cycle.id, ...slot });
    }
    for (const execution of cycle.executions) {
      const slot = cycle.slots.find((s) => s.id === execution.slotId);
      if (!slot) throw new Error(`Dangling slot: ${execution.slotId}`);
      if (
        slot.releaseId !== execution.releaseId ||
        slot.testId !== execution.testId
      )
        throw new Error(`Execution scope conflicts with slot: ${execution.id}`);
      execution.segments = deduplicate(execution.segments, "segment").sort(
        byId,
      );
      const localOperations = new Map<string, Operation>();
      for (const segment of execution.segments) {
        if (
          segment.touchpoint !== cycle.scope.touchpoint &&
          segment.paths.some((p) => p.operations.some((op) => op.inScope))
        )
          throw new Error(
            `In-scope segment conflicts with cycle touchpoint: ${segment.id}`,
          );
        segment.paths = deduplicate(segment.paths, "path").sort(byId);
        for (const path of segment.paths) {
          path.operations = deduplicate(path.operations, "operation");
          for (const op of path.operations) {
            op.subjectId = subject(op.subjectId);
            if (op.planId) {
              const planned = slot.operations.find((p) => p.id === op.planId);
              if (
                !planned ||
                planned.subjectId !== op.subjectId ||
                planned.journeyId !== segment.journeyId ||
                planned.inScope !== op.inScope
              )
                throw new Error(`Conflicting planned operation: ${op.id}`);
            }
            op.attempts = deduplicate(op.attempts, "attempt").sort(byId);
            for (const attempt of op.attempts) {
              if (
                attempt.fallbackOf &&
                !op.attempts.some((a) => a.id === attempt.fallbackOf)
              )
                throw new Error(`Dangling fallback: ${attempt.fallbackOf}`);
              if (attempt.fallbackOf === attempt.id)
                throw new Error(`Self-referencing fallback: ${attempt.id}`);
              register(attempt.id, { operationId: op.id, ...attempt });
            }
            register(op.id, {
              executionId: execution.id,
              pathId: path.id,
              ...op,
            });
            localOperations.set(op.id, op);
            operations.set(op.id, {
              cycle,
              slot,
              execution,
              segment,
              path,
              operation: op,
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
      execution.observations = deduplicate(
        execution.observations,
        "observation",
      ).sort(byId);
      for (const obs of execution.observations) {
        method(obs.methodId);
        obs.roles = canonicalRoles(obs.roles);
        for (const ref of [
          ...obs.operationIds,
          obs.atOperationId,
          ...obs.targetOperationIds,
          ...Object.values(obs.roleOperationIds),
        ]) {
          if (!localOperations.has(ref))
            throw new Error(`Dangling observation operation: ${ref}`);
        }
        for (const attemptId of Object.values(obs.roleAttemptIds ?? {})) {
          if (
            ![...localOperations.values()].some((op) =>
              op.attempts.some((a) => a.id === attemptId),
            )
          )
            throw new Error(`Dangling observation attempt: ${attemptId}`);
        }
        for (const [role, attemptId] of Object.entries(
          obs.roleAttemptIds ?? {},
        )) {
          const op = localOperations.get(obs.roleOperationIds[role] ?? "");
          if (!op?.attempts.some((a) => a.id === attemptId))
            throw new Error(
              `Attempt does not belong to semantic role: ${obs.id}/${role}`,
            );
        }
        if (methods.get(obs.methodId)!.kind === "focus-restoration")
          for (const role of ["invoking", "returning"]) {
            const op = localOperations.get(obs.roleOperationIds[role] ?? "");
            if (obs.roles[role] && op && obs.roles[role] !== op.subjectId)
              throw new Error(
                `Semantic role conflicts with operation topology: ${obs.id}/${role}`,
              );
          }
        if (obs.checkId || obs.scanId) {
          const planned = slot.checks.find(
            (c) => c.id === (obs.checkId ?? obs.scanId),
          );
          if (!planned || planned.methodId !== obs.methodId)
            throw new Error(
              `Dangling or conflicting observation check: ${obs.id}`,
            );
          if (obs.scanId && planned.scope !== "scan")
            throw new Error(`Not a planned scan: ${obs.scanId}`);
          if (
            obs.checkId &&
            (canonical(planned.roles) !== canonical(obs.roles) ||
              canonical(planned.context ?? {}) !== canonical(obs.context ?? {}))
          )
            throw new Error(`Conflicting check semantics: ${obs.id}`);
        }
        register(obs.id, { executionId: execution.id, ...obs });
      }
      register(execution.id, { cycleId: cycle.id, ...execution });
    }
  }
  const aliasKeys = new Map<string, string>();
  const aliasIds = new Set<string>();
  for (const alias of evaluations.findingAliases) {
    if (
      (aliasKeys.has(alias.candidateKey) &&
        aliasKeys.get(alias.candidateKey) !== alias.id) ||
      (aliasIds.has(alias.id) && aliasKeys.get(alias.candidateKey) !== alias.id)
    )
      throw new Error("Conflicting finding alias");
    aliasKeys.set(alias.candidateKey, alias.id);
    aliasIds.add(alias.id);
  }
  const snapshotKeys = new Map<string, string>();
  for (const snapshot of snapshots) {
    if (snapshot.synthetic !== evaluations.synthetic)
      throw new Error("Cannot mix synthetic and real issue snapshots");
    const key = `${snapshot.url}\n${snapshot.observedAt}`;
    if (snapshotKeys.has(key) && snapshotKeys.get(key) !== snapshot.status)
      throw new Error(`Conflicting issue snapshot: ${snapshot.url}`);
    snapshotKeys.set(key, snapshot.status);
  }
  return {
    evaluations,
    experiences,
    issues,
    snapshots,
    operations,
    checks,
    methods,
    subjects,
    experienceIds,
    aliasKeys,
  };
}

export function actualModalities(
  obs: Pick<Observation, "roleOperationIds" | "roleAttemptIds">,
  operations: Map<string, OperationContext>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [role, id] of Object.entries(obs.roleOperationIds)) {
    const op = operations.get(id)?.operation;
    if (!op || op.outcome === "not-executed") continue;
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
    if (modality) result[role] = modality;
  }
  return result;
}

export function actualCheckOperations(
  check: Check,
  executionId: string,
  operations: Map<string, OperationContext>,
) {
  const actual = [...operations.values()].filter(
    (o) => o.execution.id === executionId,
  );
  const resolve = (planId: string) => {
    const matches = actual.filter((o) => o.operation.planId === planId);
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

export const actualOutcomes = new Set([
  "passed",
  "failed",
  "unverifiable",
  "not-applicable",
]);
export const usableOutcomes = new Set(["passed", "failed"]);

export function isActualOutcome(value: string): value is ActualOutcome {
  return actualOutcomes.has(value);
}

export type PreparedInput = ReturnType<typeof prepare>;
