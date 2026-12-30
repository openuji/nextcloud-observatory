import type { Experience } from "../authored.js";
import type { CheckDeclaration } from "../evidence.js";

/** A check concerns every experience that contains one of its two transitions. */
export function concerns(check: CheckDeclaration, experience: Experience): boolean {
  return (
    experience.subjects.includes(check.invokingTransition) ||
    experience.subjects.includes(check.returningTransition)
  );
}

export type ExperienceRef = Readonly<{ id: string; label: string }>;

export function experiencesOf(
  check: CheckDeclaration,
  experiences: readonly Experience[],
): ExperienceRef[] {
  return experiences
    .filter((experience) => concerns(check, experience))
    .map(({ id, label }) => ({ id, label }));
}
