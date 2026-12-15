import { createHash } from "node:crypto";
import type {
  ActualCheckOutcome,
  CheckResult,
  FindingAlias,
  FindingSubject,
  FocusFindingSubject,
  ModelSubject,
  Operation,
  PlannedCheck,
} from "../types.js";

// Source: journey-mesh packages/focus/src/kind.ts
export const FOCUS_RESTORE_CHECK_KIND = "urn:openuji:check:focus-restore";

const VALID_ACTUAL_OUTCOMES: ReadonlySet<string> = new Set([
  "passed",
  "failed",
  "unverifiable",
  "not-applicable",
]);

const URL_SAFE_SLUG = /^[A-Za-z0-9_-]+$/;

export function isActualOutcome(value: string): value is ActualCheckOutcome {
  return VALID_ACTUAL_OUTCOMES.has(value);
}

/** Deterministic sorted-key JSON encoding; preserves array order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b, "en"));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function modalityFromExplicitAttempt(
  operation: Operation,
  attemptId: string,
): string | undefined {
  const attempt = operation.attempts.find((a) => a.id === attemptId);
  if (!attempt) {
    throw new Error(
      `Attempt "${attemptId}" does not belong to operation "${operation.id}"`,
    );
  }
  return attempt.outcome !== "not-executed" ? attempt.modalityId : undefined;
}

function uniformAttemptModality(
  operation: Operation,
): { uniform: boolean; modalityId?: string } {
  const modalities = new Set<string>();
  for (const attempt of operation.attempts) {
    if (attempt.outcome === "not-executed") continue;
    if (!attempt.modalityId) return { uniform: false };
    modalities.add(attempt.modalityId);
  }
  if (modalities.size > 1) return { uniform: false };
  return { uniform: true, modalityId: [...modalities][0] };
}

/**
 * Derive actual modality strictly from executed operation/attempts.
 * Never falls back to intended modality; returns undefined for mixed or unknown attempts.
 */
export function actualModality(
  operation: Operation | undefined,
  attemptId?: string,
): string | undefined {
  if (!operation || operation.outcome === "not-executed") return undefined;
  if (attemptId) return modalityFromExplicitAttempt(operation, attemptId);

  const attempts = uniformAttemptModality(operation);
  if (!attempts.uniform) return undefined;
  if (
    operation.modalityId &&
    attempts.modalityId &&
    operation.modalityId !== attempts.modalityId
  ) {
    return undefined;
  }
  return operation.modalityId ?? attempts.modalityId;
}

function resolveOptionalSubject(
  id: string | undefined,
  resolveSubjectId: (id: string) => string,
): string | undefined {
  return id ? resolveSubjectId(id) : undefined;
}

function mergeTransitionIds(
  primary: string | undefined,
  secondary: string | undefined,
  conflictMessage: string,
): string | undefined {
  if (primary && secondary && primary !== secondary) {
    throw new Error(conflictMessage);
  }
  return primary ?? secondary;
}

function sourceReferenceId(
  check: PlannedCheck,
  key: "targetEdge" | "afterEdge",
  resolveSubjectId: (id: string) => string,
): string | undefined {
  const value = check.source?.references?.[key];
  return typeof value === "string" ? resolveSubjectId(value) : undefined;
}

/**
 * Resolve canonical invoking/returning transitions for a focus-restore check.
 * Throws if explicit fields conflict with source references or planned transitions.
 */
export function focusTransitions(
  check: PlannedCheck,
  result: CheckResult | undefined,
  resolveSubjectId: (id: string) => string,
): { invokingTransitionId?: string; returningTransitionId?: string } {
  const plannedInvoking = mergeTransitionIds(
    resolveOptionalSubject(check.invokingTransitionId, resolveSubjectId),
    sourceReferenceId(check, "targetEdge", resolveSubjectId),
    `Conflicting invoking transition on planned check: ${check.id}`,
  );
  const plannedReturning = mergeTransitionIds(
    resolveOptionalSubject(check.returningTransitionId, resolveSubjectId),
    sourceReferenceId(check, "afterEdge", resolveSubjectId),
    `Conflicting returning transition on planned check: ${check.id}`,
  );

  const invokingTransitionId = mergeTransitionIds(
    resolveOptionalSubject(result?.invokingTransitionId, resolveSubjectId),
    plannedInvoking,
    `Check result invoking transition conflicts with plan: ${result?.id}`,
  );
  const returningTransitionId = mergeTransitionIds(
    resolveOptionalSubject(result?.returningTransitionId, resolveSubjectId),
    plannedReturning,
    `Check result returning transition conflicts with plan: ${result?.id}`,
  );

  return { invokingTransitionId, returningTransitionId };
}

/** Semantic obligation for focus restoration. Unknown required facts never match as wildcards. */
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
  if (
    facts.checkKind !== FOCUS_RESTORE_CHECK_KIND ||
    !facts.invokingTransitionId ||
    !facts.returningTransitionId ||
    !facts.invokingModalityId ||
    !facts.returningModalityId
  ) {
    return undefined;
  }
  return {
    productId,
    checkKind: FOCUS_RESTORE_CHECK_KIND,
    invokingTransitionId: facts.invokingTransitionId,
    returningTransitionId: facts.returningTransitionId,
    invokingModalityId: facts.invokingModalityId,
    returningModalityId: facts.returningModalityId,
  };
}

export function findingSubjectKey(subject: FindingSubject): string {
  return canonicalJson(subject);
}

/** Validate explicitly reviewed finding-subject-to-slug aliases. */
export function createFindingAliasMap(
  aliases: readonly FindingAlias[] = [],
): ReadonlyMap<string, string> {
  const keyToSlug = new Map<string, string>();
  const usedSlugs = new Set<string>();

  for (const alias of aliases) {
    if (!URL_SAFE_SLUG.test(alias.slug) || alias.slug in Object.prototype) {
      throw new Error(`Invalid finding alias slug: ${alias.slug}`);
    }
    const existingSlug = keyToSlug.get(alias.findingSubjectKey);
    if (existingSlug && existingSlug !== alias.slug) {
      throw new Error(
        `Conflicting finding alias for key: ${alias.findingSubjectKey}`,
      );
    }
    if (!existingSlug && usedSlugs.has(alias.slug)) {
      throw new Error(`Duplicate finding alias slug: ${alias.slug}`);
    }
    keyToSlug.set(alias.findingSubjectKey, alias.slug);
    usedSlugs.add(alias.slug);
  }

  return keyToSlug;
}

/** Compute an opaque, URL-safe, deterministic slug for a finding subject. */
export function findingSlug(
  subject: FindingSubject,
  aliasMap: ReadonlyMap<string, string>,
): string {
  const key = findingSubjectKey(subject);
  const aliased = aliasMap.get(key);
  if (aliased) return aliased;

  const hash = createHash("sha256").update(key).digest("hex");
  return `f-${hash}`;
}

/** Detect slug collisions or reserved prototype keys instead of silently overwriting. */
export function registerFindingSlug(
  slugToKey: Map<string, string>,
  slug: string,
  key: string,
): void {
  if (slug in Object.prototype) {
    throw new Error(`Reserved finding slug: ${slug}`);
  }
  const existingKey = slugToKey.get(slug);
  if (existingKey && existingKey !== key) {
    throw new Error(`Finding slug collision: ${slug}`);
  }
  slugToKey.set(slug, key);
}

export function findingTitle(
  subject: FindingSubject,
  checkLabel: string | undefined,
  subjectById: ReadonlyMap<string, ModelSubject>,
): string {
  const baseLabel = checkLabel ?? "Focus restoration";
  const targetLabel = subjectById.get(subject.invokingTransitionId)?.label;
  return targetLabel ? `${baseLabel}: ${targetLabel}` : baseLabel;
}

export function expectedBehaviorFor(
  checkKind: string,
  explicit?: string,
): string | null {
  if (explicit) return explicit;
  if (checkKind === FOCUS_RESTORE_CHECK_KIND) {
    return "After the invoked surface closes, focus returns to its invoking control.";
  }
  return null;
}
