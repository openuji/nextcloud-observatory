export interface Scope {
  readonly platform: string;
  readonly touchpoint: string;
  readonly browser: string;
  readonly device: string;
}

export interface Release {
  readonly id: string;
  readonly track?: string;
}

export interface ModelSubject {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly documentId?: string;
  readonly revision?: string;
  readonly sourceIds?: readonly string[];
  readonly members?: readonly string[];
}

export interface SubjectAlias {
  readonly from: string;
  readonly to: string;
}

export interface FindingAlias {
  readonly findingSubjectKey: string;
  readonly slug: string;
}

export interface Experience {
  readonly id: string;
  readonly label: string;
  readonly subjects: readonly string[];
}

export type EvidenceRef =
  | {
      readonly availability: "available";
      readonly href: string;
      readonly contentType: string;
      readonly anchor?: string;
    }
  | {
      readonly availability: "unavailable";
      readonly reason: string;
    };

export interface SourceRef {
  readonly runId?: string;
  readonly testId?: string;
  readonly id?: string;
  readonly executionId?: string;
  readonly at?: string;
  readonly target?: string;
  readonly references?: Readonly<Record<string, string | readonly string[]>>;
}

export type OperationKind = "state" | "transition" | "control-flow";
export type OperationOutcome =
  | "passed"
  | "failed"
  | "unverifiable"
  | "not-executed";
export type CheckApplicability = "applicable" | "not-applicable" | "unknown";
export type ActualCheckOutcome =
  | "passed"
  | "failed"
  | "unverifiable"
  | "not-applicable";

export interface PlannedOperation {
  readonly id: string;
  readonly subjectId: string;
  readonly journeyId: string;
  readonly inScope: boolean;
  readonly kind: OperationKind;
}

export interface PlannedCheck {
  readonly id: string;
  readonly checkKind: string;
  readonly label?: string;
  readonly checkpointOperationId: string;
  readonly targetOperationId?: string;
  readonly invokingTransitionId?: string;
  readonly returningTransitionId?: string;
  readonly returningOperationId?: string;
  readonly intendedInvokingModalityId?: string;
  readonly intendedReturningModalityId?: string;
  readonly applicability: CheckApplicability;
  readonly source?: SourceRef;
}

export interface PlannedExecution {
  readonly id: string;
  readonly releaseId: string;
  readonly testId: string;
  readonly inputModeId: string;
  readonly expectationsKnown: boolean;
  readonly operations: readonly PlannedOperation[];
  readonly checks: readonly PlannedCheck[];
}

export interface OperationAttempt {
  readonly id: string;
  readonly modalityId?: string;
  readonly materialisationId?: string;
  readonly outcome: OperationOutcome;
  readonly fallbackOf?: string;
  readonly gestures?: readonly string[];
}

export interface Operation {
  readonly id: string;
  readonly planId?: string;
  readonly subjectId: string;
  readonly inScope: boolean;
  readonly kind: OperationKind;
  readonly outcome: OperationOutcome;
  readonly occurrence?: Readonly<Record<string, string>>;
  readonly source?: SourceRef;
  readonly modalityId?: string;
  readonly materialisationId?: string;
  readonly attempts: readonly OperationAttempt[];
  readonly evidence: readonly EvidenceRef[];
}

export interface Path {
  readonly id: string;
  readonly proposal: string;
  readonly source: string;
  readonly operations: readonly Operation[];
}

export interface Segment {
  readonly id: string;
  readonly journeyId: string;
  readonly touchpoint: string;
  readonly resolver: {
    readonly id: string;
    readonly revision?: string;
    readonly policies?: Readonly<Record<string, string>>;
  };
  readonly selection?: Readonly<Record<string, string>>;
  readonly paths: readonly Path[];
}

export interface CheckResult {
  readonly id: string;
  readonly checkId: string;
  readonly checkKind: string;
  readonly checkLabel?: string;
  readonly expectedBehavior?: string;
  readonly observerId?: string;
  readonly observerVersion?: string;
  readonly wcagRefs?: readonly string[];
  readonly operationIds: readonly string[];
  readonly checkpointOperationId: string;
  readonly targetOperationId?: string;
  readonly invokingTransitionId?: string;
  readonly returningTransitionId?: string;
  readonly invokingOperationId?: string;
  readonly returningOperationId?: string;
  readonly invokingAttemptId?: string;
  readonly returningAttemptId?: string;
  /** Valid actual outcomes are "passed" | "failed" | "unverifiable" | "not-applicable". */
  readonly outcome: string;
  readonly reason?: string;
  readonly observedAt?: string;
  readonly evidence: readonly EvidenceRef[];
  readonly source?: SourceRef;
  readonly rawResult?: {
    readonly checkId: string;
    readonly executionId: string;
    readonly status: "passed" | "failed";
    readonly message?: string;
  };
}

export interface Execution {
  readonly id: string;
  readonly plannedExecutionId: string;
  readonly testId: string;
  readonly releaseId: string;
  readonly outcome: "completed" | "failed" | "blocked" | "not-applicable";
  readonly checkObservers?: Readonly<Record<string, string>>;
  readonly environment?: {
    readonly fixtureRevision: string;
    readonly configRevision: string;
    readonly toolRevision: string;
    readonly modelRevision: string;
    readonly conditions: Readonly<Record<string, string>>;
  };
  readonly segments: readonly Segment[];
  readonly checkResults: readonly CheckResult[];
}

export interface EvaluationRound {
  readonly id: string;
  readonly productId: string;
  readonly population: "release" | "pr";
  readonly scope: Scope;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly plannedExecutions: readonly PlannedExecution[];
  readonly executions: readonly Execution[];
}

export type IssueStatus = "open" | "closed" | "unknown";

export interface IssueAssociation {
  readonly findingSlug: string;
  readonly url: string;
}

export interface IssueSnapshot {
  readonly url: string;
  readonly status: IssueStatus;
  readonly observedAt: string;
}

export interface RawEvaluationData {
  readonly productId: string;
  readonly releases: readonly Release[];
  readonly evaluationRounds: readonly EvaluationRound[];
  readonly subjects: readonly ModelSubject[];
  readonly subjectAliases?: readonly SubjectAlias[];
  readonly findingAliases?: readonly FindingAlias[];
  readonly experiences: readonly Experience[];
  readonly issues?: readonly IssueAssociation[];
  readonly issueSnapshots?: readonly IssueSnapshot[];
}

export interface ReportSelection {
  readonly productId: string;
  readonly population?: "release" | "pr";
  readonly scope?: Scope;
  readonly evaluationRoundId?: string;
  readonly asOf: string;
  readonly issueAsOf?: string;
}

export interface FocusFindingSubject {
  readonly productId: string;
  readonly checkKind: "urn:openuji:check:focus-restore";
  readonly invokingTransitionId: string;
  readonly returningTransitionId: string;
  readonly invokingModalityId: string;
  readonly returningModalityId: string;
}

export type FindingSubject = FocusFindingSubject;

export type Availability = "evaluated" | "partial" | "not-evaluated";

export interface ExperienceCell {
  findingCount: number | null;
  findingSlugs: string[];
  availability: Availability;
}

export interface ExperienceRow {
  id: string;
  label: string;
  releases: Record<string, ExperienceCell>;
}

export interface ExperiencesView {
  releases: string[];
  experiences: ExperienceRow[];
}

export interface IssueSummary {
  url: string;
  status: IssueStatus;
  observedAt: string | null;
}

export interface FindingListItem {
  slug: string;
  title: string;
  checkKind: string;
  affectedReleases: string[];
  experienceIds: string[];
  currentFailureCount: number;
  firstFailureRoundFinishedAt: string;
  lastFailureRoundFinishedAt: string;
  issues: IssueSummary[];
}

export type FindingsView = FindingListItem[];

export interface ActualFindingResult {
  kind: "actual";
  id: string;
  evaluationRoundId: string;
  evaluationRoundFinishedAt: string;
  releaseId: string;
  plannedExecutionId: string;
  executionId: string;
  checkId: string;
  outcome: ActualCheckOutcome;
  observedAt?: string;
  reason?: string;
  pathIds: string[];
  operationIds: string[];
  invokingModalityId?: string;
  returningModalityId?: string;
  materialisationRefs: string[];
  evidence: EvidenceRef[];
}

export interface MissingPlannedResult {
  kind: "missing-planned";
  evaluationRoundId: string;
  evaluationRoundFinishedAt: string;
  releaseId: string;
  plannedExecutionId: string;
  executionId: string | null;
  checkId: string;
  outcome: "not-executed" | "missing-result" | "not-applicable";
  applicability: CheckApplicability;
  reason: string;
  pathIds: string[];
  operationIds: string[];
}

export type FindingResultItem = ActualFindingResult | MissingPlannedResult;

export interface ReproductionPath {
  pathId: string;
  evaluationRoundId: string;
  releaseId: string;
  executionId: string;
  segmentId: string;
  journeyId: string;
  proposal: string;
  source: string;
  resolver: Segment["resolver"];
  selection?: Segment["selection"];
  current: boolean;
  resultIds: string[];
  operations: Operation[];
}

export interface FindingIssueDetail extends IssueSummary {
  snapshots: { status: IssueStatus; observedAt: string }[];
}

export interface FindingDetail {
  slug: string;
  title: string;
  checkKind: string;
  subject: FindingSubject;
  expectedBehavior: string | null;
  affectedReleases: string[];
  experienceIds: string[];
  results: FindingResultItem[];
  reproductionPaths: ReproductionPath[];
  issues: FindingIssueDetail[];
}

export type FindingDetailsView = Record<string, FindingDetail>;
