import { canonicalJson } from "./finding-identity.js";
import type { Experience, ModelSubject, SubjectAlias } from "../types.js";

export interface SubjectRegistry {
  readonly subjectById: ReadonlyMap<string, ModelSubject>;
  readonly resolveSubjectId: (id: string) => string;
  readonly expandSubjectIds: (id: string) => readonly string[];
}

export type ExperienceLookup = (subjectIds: readonly string[]) => string[];

/** Resolve reviewed subject aliases and composite member expansion. */
export function createSubjectRegistry(
  subjects: readonly ModelSubject[],
  subjectAliases: readonly SubjectAlias[] = [],
): SubjectRegistry {
  const subjectById = new Map<string, ModelSubject>();
  for (const subject of subjects) {
    const existing = subjectById.get(subject.id);
    if (existing && canonicalJson(existing) !== canonicalJson(subject)) {
      throw new Error(`Conflicting model subject: ${subject.id}`);
    }
    subjectById.set(subject.id, subject);
  }

  const aliases = new Map<string, string>();
  for (const alias of subjectAliases) {
    const existing = aliases.get(alias.from);
    if (existing && existing !== alias.to) {
      throw new Error(`Conflicting subject alias: ${alias.from}`);
    }
    aliases.set(alias.from, alias.to);
  }

  const resolveSubjectId = (original: string): string => {
    let current = original;
    const visited = new Set<string>();
    while (aliases.has(current)) {
      if (visited.has(current)) {
        throw new Error(`Cyclic subject alias: ${current}`);
      }
      visited.add(current);
      current = aliases.get(current)!;
    }
    if (!subjectById.has(current)) {
      throw new Error(`Unknown model subject: ${original}`);
    }
    return current;
  };

  for (const alias of subjectAliases) {
    resolveSubjectId(alias.from);
  }

  const expand = (id: string, visited: ReadonlySet<string>): string[] => {
    const canonicalId = resolveSubjectId(id);
    if (visited.has(canonicalId)) {
      throw new Error(`Cyclic subject membership: ${canonicalId}`);
    }
    const nextVisited = new Set(visited).add(canonicalId);
    const members = subjectById.get(canonicalId)!.members ?? [];
    return [
      canonicalId,
      ...members.flatMap((member) => expand(member, nextVisited)),
    ];
  };

  const expandedById = new Map<string, readonly string[]>(
    [...subjectById.keys()].map((id) => [
      id,
      [...new Set(expand(id, new Set()))],
    ]),
  );

  return {
    subjectById,
    resolveSubjectId,
    expandSubjectIds: (id) => expandedById.get(resolveSubjectId(id))!,
  };
}

/** Map canonical subject IDs to authored experience IDs in declared order. */
export function createExperienceLookup(
  experiences: readonly Experience[],
  subjects: SubjectRegistry,
): ExperienceLookup {
  const experienceOrder = new Map<string, number>();
  const bySubject = new Map<string, Set<string>>();

  experiences.forEach((experience, index) => {
    if (experienceOrder.has(experience.id)) {
      throw new Error(`Duplicate experience ID: ${experience.id}`);
    }
    experienceOrder.set(experience.id, index);

    for (const rawSubjectId of experience.subjects) {
      for (const expandedId of subjects.expandSubjectIds(rawSubjectId)) {
        const set = bySubject.get(expandedId) ?? new Set<string>();
        set.add(experience.id);
        bySubject.set(expandedId, set);
      }
    }
  });

  return (subjectIds) => {
    const matched = new Set<string>();
    for (const id of subjectIds) {
      const canonicalId = subjects.resolveSubjectId(id);
      for (const experienceId of bySubject.get(canonicalId) ?? []) {
        matched.add(experienceId);
      }
    }
    return [...matched].sort(
      (a, b) => experienceOrder.get(a)! - experienceOrder.get(b)!,
    );
  };
}

/** Order a set of experience IDs by the authored experience list order. */
export function sortExperiencesInAuthoredOrder(
  experienceIds: Iterable<string>,
  experiences: readonly Experience[],
): string[] {
  const order = new Map(experiences.map((exp, index) => [exp.id, index]));
  return [...new Set(experienceIds)].sort(
    (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
  );
}
