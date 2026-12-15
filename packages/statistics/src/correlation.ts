import { canonical, digest } from "./canonical.js";
import type { Method } from "./schema.js";

export interface CandidateSubject {
  roles: Record<string, string>;
  context?: Record<string, string>;
  actualModalities: Record<string, string>;
}

/** v1 keys describe semantic obligations, not implementation root causes. */
export function candidateKey(
  productId: string,
  method: Method,
  subject: CandidateSubject,
): string | undefined {
  if (method.kind === "focus-restoration") {
    const { invoking, returning } = subject.roles;
    const invokingModality = subject.actualModalities.invoking;
    const returningModality = subject.actualModalities.returning;
    if (!invoking || !returning || !invokingModality || !returningModality)
      return;
    return canonical({
      version: 1,
      productId,
      kind: method.kind,
      requirement: method.requirement,
      roles: {
        invoking,
        returning,
        ...(subject.roles.entry ? { entry: subject.roles.entry } : {}),
      },
      context: subject.context ?? {},
      modalities: { invoking: invokingModality, returning: returningModality },
    });
  }
  const control = subject.roles.control;
  if (!control || !method.ruleId) return;
  return canonical({
    version: 1,
    productId,
    kind: method.kind,
    requirement: method.requirement,
    ruleId: method.ruleId,
    roles: { control },
    context: subject.context ?? {},
  });
}

export const findingId = (key: string): string => `f-${digest(key)}`;
