import type { FindingSubject } from "./correlation.js";
import type {
  Check,
  PlannedAuditScope,
  EvaluationRound,
  Execution,
  Observation,
  Operation,
  Path,
  Scope,
  Segment,
  PlannedExecution,
  Evidence,
} from "./schema.js";

export type ActualOutcome =
  | "passed"
  | "failed"
  | "unverifiable"
  | "not-applicable";
export type Outcome = ActualOutcome | "not-executed" | "missing-result";
export type Availability = "evaluated" | "partial" | "not-evaluated";
export interface Diagnostic {
  code: string;
  message: string;
  evaluationRoundId?: string;
  releaseId?: string;
  plannedExecutionId?: string;
  observationId?: string;
  experienceIds?: string[];
  record?: unknown;
}
export interface OperationContext {
  round: EvaluationRound;
  plannedExecution: PlannedExecution;
  execution: Execution;
  segment: Segment;
  path: Path;
  operation: Operation;
}
type ActualObservation<T> = T extends Observation
  ? Omit<T, "outcome"> & { outcome: ActualOutcome }
  : never;
export type ObservationRecord = ActualObservation<Observation> & {
  outcome: ActualOutcome;
  evaluationRoundId: string;
  evaluationRoundFinishedAt: string;
  releaseId: string;
  plannedExecutionId: string;
  inputModeId: string;
  executionId: string;
  journeyIds: string[];
  segmentIds: string[];
  pathIds: string[];
  environment: Execution["environment"];
  experienceIds: string[];
  invokingModalityId?: string;
  returningModalityId?: string;
  attempts: Operation["attempts"];
  materialisationRefs: string[];
};
export interface VerificationRef {
  id: string;
  checkId?: string;
  auditScopeId?: string;
  observationId?: string;
  plannedExecutionId: string;
  executionId: string | null;
  pathIds: string[];
  operationIds: string[];
  applicability: "applicable" | "not-applicable" | "unknown";
  plannedCheck?: Check;
  plannedAuditScope?: PlannedAuditScope;
  plannedOperations?: PlannedExecution["operations"];
  reason?: string;
}
export interface Verification {
  evaluationRoundId: string;
  releaseId: string;
  results: Record<Outcome, VerificationRef[]>;
}
export interface IssueSummary {
  url: string;
  status: "open" | "closed" | "unknown";
  observedAt: string | null;
}
interface FindingSummaryFields {
  id: string;
  title: string;
  affectedReleases: string[];
  experienceIds: string[];
  journeyIds: string[];
  currentExperienceIds: string[];
  currentJourneyIds: string[];
  failureObservationCount: number;
  firstFailureRoundFinishedAt: string;
  lastFailureRoundFinishedAt: string;
  lastEvaluatedRoundFinishedAt: string;
  issues: IssueSummary[];
  detailHref: string;
}
export type FindingSummary = FindingSummaryFields &
  (
    | {
        checkKind: string;
        checkLabel: string;
        observerKind?: never;
        observerLabel?: never;
        ruleId?: never;
        ruleLabel?: never;
      }
    | {
        observerKind: "axe";
        observerLabel: string;
        ruleId: string;
        ruleLabel: string;
        checkKind?: never;
        checkLabel?: never;
      }
  );
export interface Trace {
  id: string;
  executionId: string;
  segmentId: string;
  journeyId: string;
  proposal: string;
  source: string;
  resolver: Segment["resolver"];
  selection?: Segment["selection"];
  operations: Operation[];
}
export interface FindingDetail {
  schemaVersion: 2;
  publicationRevision: string;
  evaluationRoundId: string;
  summary: FindingSummary;
  correlationVersion: 2;
  findingSubject: FindingSubject;
  findingSubjectKey: string;
  sourceRefs: unknown[];
  expectedBehavior: string | null;
  observations: ObservationRecord[];
  paths: Trace[];
  reproductionPaths: {
    pathId: string;
    observationIds: string[];
    current: boolean;
  }[];
  verification: Verification[];
  history: Verification[];
  issues: {
    summary: IssueSummary;
    snapshots: { status: IssueSummary["status"]; observedAt: string }[];
  }[];
}
export interface Cell {
  availability: Availability;
  findingIds: string[];
  findingCount: number | null;
  reasons: string[];
}
export interface ExperienceRow {
  experienceId: string;
  label: string;
  journeyIds: string[];
  journeyCount: number;
  releases: Record<string, Cell>;
}
export interface Envelope {
  schemaVersion: 2;
  publicationRevision: string;
  evaluationRoundId: string;
}
export interface ReportDataset {
  manifest: Envelope & {
    productId: string;
    synthetic: boolean;
    population: "release" | "pr";
    scope: Scope;
    releaseIds: string[];
    evaluationRoundFinishedAt: string;
    asOf: string;
    issueAsOf: string;
    revisions: {
      source: string;
      mapping: string;
      issues: string;
      correlation: 2;
    };
    paths: { experiences: string; findings: string };
    incomplete: boolean;
    diagnostics: Diagnostic[];
  };
  experiences: Envelope & {
    releaseIds: string[];
    experiences: ExperienceRow[];
  };
  findings: Envelope & { incomplete: boolean; findings: FindingSummary[] };
  details: Record<string, FindingDetail>;
  evidence: { href: string; contentType: string; content: string }[];
}
export type { Evidence };
