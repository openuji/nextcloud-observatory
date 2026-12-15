import { canonical, digest } from "./canonical.js";

// Source: journey-mesh 27060aa, packages/focus/src/kind.ts. No browser dependency.
export const focusRestoreCheckKind = "urn:openuji:check:focus-restore";
export interface FocusFindingSubject {
  readonly version: 2;
  readonly productId: string;
  readonly checkKind: typeof focusRestoreCheckKind;
  readonly invokingTransitionId: string;
  readonly returningTransitionId: string;
  readonly invokingModalityId: string;
  readonly returningModalityId: string;
}
export interface AxeFindingSubject {
  readonly version: 2;
  readonly productId: string;
  readonly observerKind: "axe";
  readonly ruleId: string;
  readonly controlId: string;
}
export type FindingSubject = FocusFindingSubject | AxeFindingSubject;

/** Semantic obligations, not implementation root causes. Unknown is never a wildcard. */
export function focusFindingSubject(
  productId: string,
  facts: {
    readonly checkKind: string;
    readonly invokingTransitionId?: string;
    readonly returningTransitionId?: string;
    readonly invokingModalityId?: string;
    readonly returningModalityId?: string;
  },
): FocusFindingSubject | undefined {
  const {
    checkKind,
    invokingTransitionId,
    returningTransitionId,
    invokingModalityId,
    returningModalityId,
  } = facts;
  if (
    checkKind !== focusRestoreCheckKind ||
    !invokingTransitionId ||
    !returningTransitionId ||
    !invokingModalityId ||
    !returningModalityId
  )
    return;
  return {
    version: 2,
    productId,
    checkKind,
    invokingTransitionId,
    returningTransitionId,
    invokingModalityId,
    returningModalityId,
  };
}
export function axeFindingSubject(
  productId: string,
  facts: {
    readonly observerKind: string;
    readonly ruleId: string;
    readonly controlId?: string;
  },
): AxeFindingSubject | undefined {
  if (facts.observerKind !== "axe" || !facts.ruleId || !facts.controlId) return;
  return {
    version: 2,
    productId,
    observerKind: "axe",
    ruleId: facts.ruleId,
    controlId: facts.controlId,
  };
}
export const findingSubjectKey = (subject: FindingSubject): string =>
  canonical(subject);
// Preserve the existing digest helper's canonical-string encoding.
export const findingId = (key: string): string => `f-${digest(key)}`;
