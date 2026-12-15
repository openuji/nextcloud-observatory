import { canonical, digest } from "./canonical.js";
import type { Method } from "./schema.js";

export interface CandidateSubject {
  roles: Record<string, string>;
  context?: Record<string, string>;
  actualModalities: Record<string, string>;
}

export interface SemanticCandidate {
  readonly key: string;
  readonly roles: Record<string, string>;
  readonly context: Record<string, string>;
  readonly actualModalities: Record<string, string>;
}

/** v1 keys describe semantic obligations, not implementation root causes. */
export function semanticCandidate(
  productId: string,
  method: Method,
  subject: CandidateSubject,
): SemanticCandidate | undefined {
  if (method.kind === "focus-restoration") {
    const { invoking, returning } = subject.roles;
    const invokingModality = subject.actualModalities.invoking;
    const returningModality = subject.actualModalities.returning;
    if (!invoking || !returning || !invokingModality || !returningModality)
      return;
    const identity = {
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
    };
    return {
      key: canonical(identity),
      roles: identity.roles,
      context: identity.context,
      actualModalities: identity.modalities,
    };
  }
  const control = subject.roles.control;
  if (!control || !method.ruleId) return;
  const identity = {
    version: 1,
    productId,
    kind: method.kind,
    requirement: method.requirement,
    ruleId: method.ruleId,
    roles: { control },
    context: subject.context ?? {},
  };
  return {
    key: canonical(identity),
    roles: identity.roles,
    context: identity.context,
    actualModalities: {},
  };
}

export function candidateKey(
  productId: string,
  method: Method,
  subject: CandidateSubject,
): string | undefined {
  return semanticCandidate(productId, method, subject)?.key;
}

export const findingId = (key: string): string => `f-${digest(key)}`;
