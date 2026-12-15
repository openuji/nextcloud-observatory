import type {
  Check,
  Cycle,
  Execution,
  Observation,
  Operation,
  Path,
  Scope,
  Segment,
  Slot,
  Evidence,
} from "./schema.js";

export type ActualOutcome =
  "passed" | "failed" | "unverifiable" | "not-applicable";
export type Outcome = ActualOutcome | "not-executed" | "missing-result";
export type Availability = "evaluated" | "partial" | "not-evaluated";
export interface Diagnostic {
  code: string;
  message: string;
  cycleId?: string;
  releaseId?: string;
  slotId?: string;
  observationId?: string;
  experienceIds?: string[];
  record?: unknown;
}
export interface OperationContext {
  cycle: Cycle;
  slot: Slot;
  execution: Execution;
  segment: Segment;
  path: Path;
  operation: Operation;
}
export interface ObservationRecord extends Omit<Observation, "outcome"> {
  outcome: ActualOutcome;
  cycleId: string;
  cycleFinishedAt: string;
  releaseId: string;
  slotId: string;
  executionId: string;
  journeyIds: string[];
  segmentIds: string[];
  pathIds: string[];
  environment: Execution["environment"];
  experienceIds: string[];
  actualModalities: Record<string, string>;
  attempts: Operation["attempts"];
  materialisationRefs: string[];
}
export interface VerificationRef {
  id: string;
  checkId?: string;
  observationId?: string;
  slotId: string;
  executionId: string | null;
  pathIds: string[];
  operationIds: string[];
  applicability: "applicable" | "not-applicable" | "unknown";
  plannedCheck?: Check;
  plannedOperations?: Slot["operations"];
  reason?: string;
}
export interface Verification {
  cycleId: string;
  releaseId: string;
  results: Record<Outcome, VerificationRef[]>;
}
export interface IssueSummary {
  url: string;
  status: "open" | "closed" | "unknown";
  observedAt: string | null;
}
export interface FindingSummary {
  id: string;
  title: string;
  methodId: string;
  affectedReleases: string[];
  experienceIds: string[];
  journeyIds: string[];
  currentExperienceIds: string[];
  currentJourneyIds: string[];
  failureObservationCount: number;
  firstFailureCycleFinishedAt: string;
  lastFailureCycleFinishedAt: string;
  lastEvaluatedCycleFinishedAt: string;
  issues: IssueSummary[];
  detailHref: string;
}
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
  schemaVersion: 1;
  publicationRevision: string;
  cycleId: string;
  summary: FindingSummary;
  semanticSubject: {
    correlationVersion: 1;
    candidateKey: string;
    roles: Record<string, string>;
    context: Record<string, string>;
    actualModalities: Record<string, string>;
    sourceRefs: unknown[];
  };
  expectedBehavior: string;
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
  schemaVersion: 1;
  publicationRevision: string;
  cycleId: string;
}
export interface ReportDataset {
  manifest: Envelope & {
    productId: string;
    synthetic: boolean;
    population: "release" | "pr";
    scope: Scope;
    releaseIds: string[];
    cycleFinishedAt: string;
    asOf: string;
    issueAsOf: string;
    revisions: {
      source: string;
      mapping: string;
      issues: string;
      correlation: 1;
      methods: { id: string; version: string }[];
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
