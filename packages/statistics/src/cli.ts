import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { generate } from "./generate.js";
import { createExperienceLookup, createSubjectRegistry } from "./helpers/subjects.js";
import type { Experience, RawEvaluationData, ReportSelection } from "./types.js";

const nonEmpty = z.string().min(1);
const isoTime = z.iso.datetime({ offset: true });
const stringRecord = z.record(nonEmpty, nonEmpty);
const operationKind = z.enum(["state", "transition", "control-flow"]);
const operationOutcome = z.enum([
  "passed",
  "failed",
  "unverifiable",
  "not-executed",
]);

const sourceRefSchema = z.object({
  runId: nonEmpty.optional(),
  testId: nonEmpty.optional(),
  id: nonEmpty.optional(),
  executionId: nonEmpty.optional(),
  at: nonEmpty.optional(),
  target: nonEmpty.optional(),
  references: z
    .record(nonEmpty, z.union([nonEmpty, z.array(nonEmpty)]))
    .optional(),
});

const evidenceRefSchema = z.discriminatedUnion("availability", [
  z.object({
    availability: z.literal("available"),
    href: nonEmpty,
    contentType: nonEmpty,
    anchor: nonEmpty.optional(),
  }),
  z.object({
    availability: z.literal("unavailable"),
    reason: nonEmpty,
  }),
]);

const plannedCheckSchema = z.object({
  id: nonEmpty,
  checkKind: nonEmpty,
  label: nonEmpty.optional(),
  checkpointOperationId: nonEmpty,
  targetOperationId: nonEmpty.optional(),
  invokingTransitionId: nonEmpty.optional(),
  returningTransitionId: nonEmpty.optional(),
  returningOperationId: nonEmpty.optional(),
  intendedInvokingModalityId: nonEmpty.optional(),
  intendedReturningModalityId: nonEmpty.optional(),
  applicability: z.enum(["applicable", "not-applicable", "unknown"]),
  source: sourceRefSchema.optional(),
});

const checkResultSchema = z.object({
  id: nonEmpty,
  checkId: nonEmpty,
  checkKind: nonEmpty,
  checkLabel: nonEmpty.optional(),
  expectedBehavior: nonEmpty.optional(),
  observerId: nonEmpty.optional(),
  observerVersion: nonEmpty.optional(),
  wcagRefs: z.array(nonEmpty).optional(),
  operationIds: z.array(nonEmpty).min(1),
  checkpointOperationId: nonEmpty,
  targetOperationId: nonEmpty.optional(),
  invokingTransitionId: nonEmpty.optional(),
  returningTransitionId: nonEmpty.optional(),
  invokingOperationId: nonEmpty.optional(),
  returningOperationId: nonEmpty.optional(),
  invokingAttemptId: nonEmpty.optional(),
  returningAttemptId: nonEmpty.optional(),
  outcome: nonEmpty,
  reason: nonEmpty.optional(),
  observedAt: isoTime.optional(),
  evidence: z.array(evidenceRefSchema),
  source: sourceRefSchema.optional(),
  rawResult: z
    .object({
      checkId: nonEmpty,
      executionId: nonEmpty,
      status: z.enum(["passed", "failed"]),
      message: nonEmpty.optional(),
    })
    .optional(),
});

const experienceSchema = z.object({
  id: nonEmpty,
  label: nonEmpty,
  subjects: z.array(nonEmpty),
});

const issueAssociationSchema = z.object({
  findingSlug: nonEmpty,
  url: z.url(),
});

const issueSnapshotSchema = z.object({
  url: z.url(),
  status: z.enum(["open", "closed", "unknown"]),
  observedAt: isoTime,
});

const rawInputSchema = z.object({
  productId: nonEmpty,
  releases: z.array(z.object({ id: nonEmpty, track: nonEmpty.optional() })).min(1),
  subjects: z.array(
    z.object({
      id: nonEmpty,
      kind: nonEmpty,
      label: nonEmpty,
      documentId: nonEmpty.optional(),
      revision: nonEmpty.optional(),
      sourceIds: z.array(nonEmpty).optional(),
      members: z.array(nonEmpty).optional(),
    }),
  ),
  subjectAliases: z.array(z.object({ from: nonEmpty, to: nonEmpty })).optional(),
  findingAliases: z
    .array(z.object({ findingSubjectKey: nonEmpty, slug: nonEmpty }))
    .optional(),
  issues: z.array(issueAssociationSchema).optional(),
  issueSnapshots: z.array(issueSnapshotSchema).optional(),
  evaluationRounds: z.array(
    z.object({
      id: nonEmpty,
      productId: nonEmpty,
      population: z.enum(["release", "pr"]),
      scope: z.object({
        platform: nonEmpty,
        touchpoint: nonEmpty,
        browser: nonEmpty,
        device: nonEmpty,
      }),
      startedAt: isoTime,
      finishedAt: isoTime.optional(),
      plannedExecutions: z.array(
        z.object({
          id: nonEmpty,
          releaseId: nonEmpty,
          testId: nonEmpty,
          inputModeId: nonEmpty,
          expectationsKnown: z.boolean(),
          operations: z.array(
            z.object({
              id: nonEmpty,
              subjectId: nonEmpty,
              journeyId: nonEmpty,
              inScope: z.boolean(),
              kind: operationKind,
            }),
          ),
          checks: z.array(plannedCheckSchema),
        }),
      ),
      executions: z.array(
        z.object({
          id: nonEmpty,
          plannedExecutionId: nonEmpty,
          testId: nonEmpty,
          releaseId: nonEmpty,
          outcome: z.enum(["completed", "failed", "blocked", "not-applicable"]),
          checkObservers: stringRecord.optional(),
          environment: z
            .object({
              fixtureRevision: nonEmpty,
              configRevision: nonEmpty,
              toolRevision: nonEmpty,
              modelRevision: nonEmpty,
              conditions: stringRecord,
            })
            .optional(),
          segments: z.array(
            z.object({
              id: nonEmpty,
              journeyId: nonEmpty,
              touchpoint: nonEmpty,
              resolver: z.object({
                id: nonEmpty,
                revision: nonEmpty.optional(),
                policies: stringRecord.optional(),
              }),
              selection: stringRecord.optional(),
              paths: z.array(
                z.object({
                  id: nonEmpty,
                  proposal: nonEmpty,
                  source: nonEmpty,
                  operations: z.array(
                    z.object({
                      id: nonEmpty,
                      planId: nonEmpty.optional(),
                      subjectId: nonEmpty,
                      inScope: z.boolean(),
                      kind: operationKind,
                      outcome: operationOutcome,
                      occurrence: stringRecord.optional(),
                      source: sourceRefSchema.optional(),
                      modalityId: nonEmpty.optional(),
                      materialisationId: nonEmpty.optional(),
                      attempts: z.array(
                        z.object({
                          id: nonEmpty,
                          modalityId: nonEmpty.optional(),
                          materialisationId: nonEmpty.optional(),
                          outcome: operationOutcome,
                          fallbackOf: nonEmpty.optional(),
                          gestures: z.array(nonEmpty).optional(),
                        }),
                      ),
                      evidence: z.array(evidenceRefSchema),
                    }),
                  ),
                }),
              ),
            }),
          ),
          checkResults: z.array(checkResultSchema),
        }),
      ),
    }),
  ),
});

async function readStructuredFile(path: string): Promise<unknown> {
  const content = await readFile(path, "utf8");
  return path.endsWith(".yaml") || path.endsWith(".yml")
    ? parseYaml(content)
    : JSON.parse(content);
}

function extractAuthoredExperiences(parsed: unknown): unknown {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object" && "experiences" in parsed) {
    return (parsed as { experiences: unknown }).experiences;
  }
  return parsed;
}

function extractIssues(parsed: unknown): unknown {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object" && "associations" in parsed) {
    return (parsed as { associations: unknown }).associations;
  }
  return parsed;
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      experiences: { type: "string" },
      issues: { type: "string" },
      snapshots: { type: "string" },
      product: { type: "string" },
      population: { type: "string", default: "release" },
      "evaluation-round": { type: "string" },
      "as-of": { type: "string" },
      "issue-as-of": { type: "string" },
      platform: { type: "string", default: "desktop" },
      touchpoint: { type: "string", default: "web" },
      browser: { type: "string", default: "chromium" },
      device: { type: "string", default: "desktop" },
      out: { type: "string", default: ".data/views" },
      help: { type: "boolean" },
    },
  });

  if (values.help) {
    console.log(
      "stats --input evaluations.json --experiences experiences.yaml --as-of ISO_TIMESTAMP [--issues issues.yaml] [--snapshots issue-snapshots.json] [--evaluation-round ID] [--issue-as-of ISO_TIMESTAMP] [--product ID] [--population release|pr] [--platform desktop --touchpoint web --browser chromium --device desktop] [--out .data/views]",
    );
    return;
  }

  if (!values.input) throw new Error("Missing --input; use --help");
  if (!values.experiences) throw new Error("Missing --experiences; use --help");
  if (!values["as-of"]) throw new Error("Missing --as-of; use --help");

  const inputDoc = (await readStructuredFile(values.input)) as Record<
    string,
    unknown
  >;
  if (Object.hasOwn(inputDoc, "experiences")) {
    throw new Error(
      "Evaluation input must not contain embedded experiences; pass authored definitions with --experiences",
    );
  }
  const experiences: readonly Experience[] = experienceSchema
    .array()
    .parse(
      extractAuthoredExperiences(
        await readStructuredFile(values.experiences),
      ),
    );
  const issues = values.issues
    ? extractIssues(await readStructuredFile(values.issues))
    : inputDoc.issues;
  const issueSnapshots = values.snapshots
    ? await readStructuredFile(values.snapshots)
    : inputDoc.issueSnapshots;

  const raw: RawEvaluationData = rawInputSchema.parse({
    ...inputDoc,
    ...(issues !== undefined ? { issues } : {}),
    ...(issueSnapshots !== undefined ? { issueSnapshots } : {}),
  });
  createExperienceLookup(
    experiences,
    createSubjectRegistry(raw.subjects, raw.subjectAliases),
  );

  const population = z.enum(["release", "pr"]).parse(values.population);
  const report: ReportSelection = {
    productId: values.product ?? raw.productId,
    population,
    evaluationRoundId: values["evaluation-round"],
    asOf: values["as-of"],
    issueAsOf: values["issue-as-of"],
    scope: {
      platform: values.platform!,
      touchpoint: values.touchpoint!,
      browser: values.browser!,
      device: values.device!,
    },
  };

  const views = generate(raw, experiences, report);
  const outDir = values.out!;
  await mkdir(outDir, { recursive: true });

  await Promise.all([
    writeFile(
      join(outDir, "experiences.json"),
      `${JSON.stringify(views.experiences, null, 2)}\n`,
    ),
    writeFile(
      join(outDir, "findings.json"),
      `${JSON.stringify(views.findings, null, 2)}\n`,
    ),
    writeFile(
      join(outDir, "finding.json"),
      `${JSON.stringify(views.finding, null, 2)}\n`,
    ),
  ]);

  console.log(
    `Wrote experiences.json, findings.json (${views.findings.length} findings), and finding.json to ${outDir}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
