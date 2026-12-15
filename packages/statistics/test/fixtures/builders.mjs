// Synthetic execution facts only. No reporting calculations or experience taxonomy.
export const releases = ["33.0.12", "34.0.7", "35.0.4"];
export const subjectId = (value) => `urn:nextcloud:mock:${value}`;
export const methodDefinitions = [
  {
    id: "axe/label@1",
    kind: "axe",
    version: "mock-1",
    ruleId: "label",
    requirement: "accessible-name",
    label: "Synthetic accessible label check",
    expectedBehavior: "The evaluated selection control has an accessible name.",
  },
  {
    id: "axe/button-name@1",
    kind: "axe",
    version: "mock-1",
    ruleId: "button-name",
    requirement: "accessible-name",
    label: "Synthetic button name check",
    expectedBehavior: "The evaluated action control has an accessible name.",
  },
  {
    id: "focus/restore@1",
    kind: "focus-restoration",
    version: "mock-1",
    requirement: "focus-returns-to-opener",
    label: "Focus restoration",
    expectedBehavior:
      "After the invoked surface closes, focus returns to its invoking control.",
  },
];

export function emptyInput(subjects) {
  return {
    schemaVersion: 2,
    synthetic: true,
    productId: "nextcloud",
    sourceRevision: "synthetic-evaluations-2",
    releases: releases.map((id) => ({ id, track: id.split(".")[0] })),
    subjects: subjects.map((s) => ({
      id: subjectId(s.id),
      kind: s.kind ?? "transition",
      label: s.label ?? s.id,
      documentId: "urn:nextcloud:mock:model",
      revision: "mock-1",
      sourceIds: [s.id],
    })),
    subjectAliases: [],
    findingAliases: [],
    methods: structuredClone(methodDefinitions),
    cycles: [],
    evidenceAssets: [],
  };
}

export function cycle(id, date) {
  return {
    id,
    productId: "nextcloud",
    population: "release",
    scope: {
      platform: "desktop",
      touchpoint: "web",
      browser: "chromium",
      device: "desktop",
    },
    startedAt: `${date}T08:00:00Z`,
    finishedAt: `${date}T09:00:00Z`,
    slots: [],
    executions: [],
  };
}

export function addExecution(input, evaluationCycle, spec) {
  const {
    release,
    journey,
    mode,
    actualModality,
    paths,
    checks,
    evidence = false,
  } = spec;
  const suffix = spec.name ?? `${release}/${journey}/${mode}`;
  const slotId = `mock:slot/${evaluationCycle.id}/${suffix}`;
  const executionId =
    spec.executionId ?? `mock:execution/${evaluationCycle.id}/${suffix}`;
  const slot = {
    id: slotId,
    releaseId: release,
    testId: journey,
    inputModeId: mode,
    expectationsKnown: true,
    operations: [],
    checks: [],
  };
  const execution = {
    id: executionId,
    slotId,
    testId: journey,
    releaseId: release,
    environment: {
      fixtureRevision: "mock-1",
      configRevision: "mock-1",
      toolRevision: "mock-1",
      modelRevision: `mock-model-${evaluationCycle.id}`,
      conditions: {},
    },
    outcome: "completed",
    segments: [],
    observations: [],
  };
  for (const p of paths) {
    const journeyId = p.journey ?? journey;
    let segment = execution.segments.find((s) => s.journeyId === journeyId);
    if (!segment) {
      segment = {
        id: `${executionId}/segment/${journeyId}`,
        journeyId,
        touchpoint: "web",
        resolver: {
          id: spec.resolver ?? (journey === "A" ? "scenario" : "dialog-paths"),
          revision: "mock-1",
        },
        selection: {
          kind: spec.resolver === "custom" ? "journey" : "scenario",
          id: journeyId,
        },
        paths: [],
      };
      execution.segments.push(segment);
    }
    const path = {
      id: `${segment.id}/path/${p.id}`,
      proposal: p.id,
      source: "urn:nextcloud:mock:model@mock-1",
      operations: [],
    };
    for (const [index, rawSubject] of p.subjects.entries()) {
      const subject =
        typeof rawSubject === "string" ? { id: rawSubject } : rawSubject;
      const id = `${path.id}/operation/${index + 1}`;
      const planId = `${slotId}/path/${p.id}/operation/${index + 1}`;
      const inScope = subject.inScope ?? subject.id !== "s1";
      const outcome = subject.outcome ?? "passed";
      const modalityId = subject.modalityId ?? actualModality;
      const materialisationId =
        subject.materialisationId ??
        `${mode}/${subject.id}/${release === "35.0.4" && subject.id === "a1" ? "variant-2" : "variant-1"}`;
      slot.operations.push({
        id: planId,
        subjectId: subjectId(subject.id),
        journeyId,
        inScope,
      });
      path.operations.push({
        id,
        planId,
        subjectId: subjectId(subject.id),
        kind: "interaction",
        inScope,
        outcome,
        ...(outcome === "not-executed"
          ? {}
          : { modalityId, materialisationId }),
        occurrence: { fileInstance: p.fileInstance ?? "synthetic-file" },
        evidence: [],
        attempts:
          outcome === "not-executed"
            ? []
            : [
                {
                  id: `${id}/attempt/primary`,
                  modalityId,
                  materialisationId,
                  outcome,
                },
              ],
      });
    }
    segment.paths.push(path);
  }
  for (const [index, specCheck] of checks.entries()) {
    const path = execution.segments
      .flatMap((s) => s.paths)
      .find((p) => p.proposal === specCheck.path);
    const at = path.operations.find(
      (o) => o.subjectId === subjectId(specCheck.at),
    );
    const target = specCheck.invoking
      ? path.operations.find(
          (o) => o.subjectId === subjectId(specCheck.invoking),
        )
      : at;
    const focus = specCheck.method === "focus/restore@1";
    const roles = focus
      ? { invoking: target.subjectId, returning: at.subjectId }
      : { control: subjectId(specCheck.control) };
    const actualRoleIds = focus
      ? { invoking: target.id, returning: at.id }
      : { control: at.id };
    const planRoleIds = focus
      ? { invoking: target.planId, returning: at.planId }
      : { control: at.planId };
    const check = {
      id: `${slotId}/check/${index + 1}`,
      methodId: specCheck.method,
      methodVersion: "mock-1",
      roles,
      atOperationId: at.planId,
      targetOperationIds: [target.planId],
      roleOperationIds: planRoleIds,
      intendedModalities: focus
        ? { invoking: actualModality, returning: actualModality }
        : {},
      applicability: specCheck.applicability ?? "applicable",
      scope: "check",
    };
    slot.checks.push(check);
    if (specCheck.outcome === null) continue;
    const observationId = `${executionId}/observation/${index + 1}`;
    const refs = [
      {
        availability: "unavailable",
        reason: "Synthetic fixture has no screenshot or video.",
      },
    ];
    if (evidence) {
      const href = `evidence/${encodeURIComponent(observationId)}.json`;
      refs.push({
        availability: "available",
        href,
        contentType: "application/json",
        anchor: observationId,
      });
      input.evidenceAssets.push({
        href,
        contentType: "application/json",
        content:
          JSON.stringify({
            synthetic: true,
            observationId,
            outcome: specCheck.outcome,
          }) + "\n",
      });
    }
    execution.observations.push({
      id: observationId,
      checkId: check.id,
      methodId: check.methodId,
      methodVersion: check.methodVersion,
      roles,
      operationIds: [...new Set([target.id, at.id])],
      roleOperationIds: actualRoleIds,
      atOperationId: at.id,
      targetOperationIds: [target.id],
      outcome: specCheck.outcome,
      ...(specCheck.reason ? { reason: specCheck.reason } : {}),
      evidence: refs,
    });
  }
  evaluationCycle.slots.push(slot);
  evaluationCycle.executions.push(execution);
  return { slot, execution };
}
