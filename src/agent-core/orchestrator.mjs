import { spawnSync } from "node:child_process";
import { join, relative } from "node:path";
import { routeIntent } from "./intent-router.mjs";
import { createLLMProvider, generateFollowUps } from "./llm-provider.mjs";
import { buildPlan, buildWorkflowSteps } from "./planner.mjs";
import { buildRetrievalContext } from "./retrieval-service.mjs";
import { buildSystemPrompt } from "./system-prompt.mjs";
import { extensionHomeModules } from "../domain/home-modules.mjs";
import { calculateGaps, summarizeGaps } from "../domain/gap-engine.mjs";
import { generateRemediationActions } from "../domain/remediation-engine.mjs";
import { runQualityChecks } from "../domain/qc-engine.mjs";
import { appendAudit } from "../domain/audit.mjs";
import { nextId, updateState } from "../domain/state-store.mjs";
import { OUTPUTS_DIR, ROOT_DIR } from "../domain/paths.mjs";
import { llmConfig, pythonExecutable, statusProgressFactors, stepWeights } from "../domain/config.mjs";
import { getSkill, skillRegistry } from "../skills/registry.mjs";

function addEvent(state, taskId, type, message, source = "Skill Orchestrator") {
  const event = {
    eventId: `EVT-${String(state.workflowEvents.length + 1).padStart(3, "0")}`,
    taskId,
    type,
    message,
    source,
    createdAt: new Date().toISOString()
  };
  state.workflowEvents.unshift(event);
  return event;
}

function activeTask(state, taskId = state.activeTaskId) {
  return state.tasks.find((task) => task.taskId === taskId);
}

function touchTask(task) {
  task.updatedAt = new Date().toISOString();
}

function taskMode(task) {
  return task?.runMode || task?.plan?.runMode || "strict";
}

function progressContribution(step) {
  const weight = stepWeights[step.skill] ?? Math.round(100 / 5);
  const factor = statusProgressFactors[step.status] ?? Number(step.progress || 0);
  return {
    stepId: step.stepId,
    skill: step.skill,
    status: step.status,
    weight,
    factor,
    contribution: Number((weight * factor / 100).toFixed(2))
  };
}

function deriveTaskState(task) {
  if (!task?.steps?.length) return task;
  if (task.status === "blocked" && task.currentStep === "input-check") {
    task.progress = Math.min(Number(task.progress || 5), 12);
    return task;
  }
  const mode = taskMode(task);
  const firstFailed = task.steps.find((step) => step.status === "failed");
  const firstReview = task.steps.find((step) => step.status === "review_required");
  const firstStale = task.steps.find((step) => step.status === "stale");
  const firstProvisional = task.steps.find((step) => step.status === "provisional");
  const firstOpen = task.steps.find((step) => step.status !== "completed");
  if (firstReview) {
    const index = task.steps.indexOf(firstReview);
    for (const later of task.steps.slice(index + 1)) {
      if (later.status === "completed") continue;
      later.status = mode === "draft" ? "provisional" : "blocked";
      later.blockingReason =
        mode === "draft"
          ? "草稿模式：基于待复核映射生成临时草稿，复核后需重新计算。"
          : "严格模式：制度映射复核完成前不可生成正式结论。";
    }
  }
  const breakdown = task.steps.map(progressContribution);
  const totalProgress = Math.round(breakdown.reduce((sum, item) => sum + item.contribution, 0));
  if (firstFailed) {
    task.status = "failed";
    task.currentStep = firstFailed.skill;
  } else if (firstReview) {
    task.status = mode === "draft" ? "provisional" : "review_required";
    task.currentStep = firstReview.skill;
  } else if (task.steps.every((step) => step.status === "completed")) {
    task.status = "completed";
    task.currentStep = "delivery";
  } else if (firstStale) {
    task.status = "stale";
    task.currentStep = firstStale.skill;
  } else if (firstProvisional) {
    task.status = "provisional";
    task.currentStep = firstProvisional.skill;
  } else if (firstOpen) {
    task.status = firstOpen.status === "blocked" ? "blocked" : "running";
    task.currentStep = firstOpen.skill;
  }
  task.progressBreakdown = breakdown;
  task.progressExplanation = {
    mode,
    weights: stepWeights,
    factors: statusProgressFactors,
    remaining: task.steps.filter((step) => step.status !== "completed").map((step) => ({
      stepId: step.stepId,
      skill: step.skill,
      status: step.status,
      reason: step.blockingReason || step.error || ""
    }))
  };
  task.progress = task.status === "completed" ? 100 : Math.min(totalProgress, 99);
  return task;
}

function evidenceTitle(record = {}) {
  return record.sourceTitle || record.sourceName || record.source || record.evidenceId;
}

function normalizeEvidenceRecord(record = {}, usedBy = {}) {
  return {
    evidenceId: record.evidenceId,
    sourceType: record.sourceType || "document",
    sourceTitle: evidenceTitle(record),
    sourceName: record.sourceName || evidenceTitle(record),
    sourceUrl: record.sourceUrl || "",
    sourceFileId: record.sourceFileId || "",
    sourceDocumentId: record.sourceDocumentId || usedBy.sourceDocumentId || "",
    clauseId: record.clauseId || usedBy.clauseId || "",
    quotedText: record.quotedText || record.excerpt || "",
    excerpt: record.excerpt || record.quotedText || "",
    pageNumber: record.pageNumber || null,
    section: record.section || record.sourceLocator || "",
    sourceLocator: record.sourceLocator || record.section || "",
    capturedAt: record.capturedAt || new Date().toISOString(),
    contentHash: record.contentHash || record.fileHash || `sha256-demo-${record.evidenceId || "unknown"}`,
    fileHash: record.fileHash || record.contentHash || `sha256-demo-${record.evidenceId || "unknown"}`,
    isAuthoritative: record.isAuthoritative ?? Boolean(record.sourceUrl?.includes("pbc.gov.cn")),
    linkStatus: record.linkStatus || (record.sourceUrl ? "reachable_in_demo" : "local_or_catalog"),
    contentCompleteness: record.contentCompleteness || "known_excerpt",
    usedByEntityType: usedBy.usedByEntityType || record.usedByEntityType || "",
    usedByEntityId: usedBy.usedByEntityId || record.usedByEntityId || ""
  };
}

function rebuildEvidenceChain(state) {
  const chain = [];
  const add = (record, usedBy) => {
    if (!record?.evidenceId) return;
    chain.push(normalizeEvidenceRecord(record, usedBy));
  };
  for (const doc of state.regulatoryDocuments || []) {
    for (const ev of doc.sourceEvidence || []) add(ev, { usedByEntityType: "RegulationDocument", usedByEntityId: doc.documentId, sourceDocumentId: doc.documentId });
  }
  for (const clause of state.regulationClauses || []) {
    for (const ev of clause.sourceEvidence || []) add(ev, { usedByEntityType: "RegulationClause", usedByEntityId: clause.clauseId, sourceDocumentId: clause.documentId, clauseId: clause.clauseId });
  }
  for (const obligation of state.regulatoryObligations || []) {
    for (const ev of obligation.sourceEvidence || []) add(ev, { usedByEntityType: "RegulatoryObligation", usedByEntityId: obligation.obligationId, sourceDocumentId: obligation.documentId, clauseId: obligation.clauseId });
  }
  for (const mapping of state.mappingLinks || []) {
    for (const ev of mapping.evidence || []) add(ev, { usedByEntityType: "MappingRecord", usedByEntityId: mapping.mappingId });
  }
  for (const gap of state.gapItems || []) {
    for (const ev of gap.sourceEvidence || []) add(ev, { usedByEntityType: "GapItem", usedByEntityId: gap.gapId });
  }
  for (const action of state.remediationActions || []) {
    for (const evidenceId of action.sourceEvidenceIds || []) {
      const existing = chain.find((item) => item.evidenceId === evidenceId) || state.evidence.find((item) => item.evidenceId === evidenceId);
      add(existing || { evidenceId, sourceType: "derived", sourceName: "整改引用证据" }, { usedByEntityType: "RemediationAction", usedByEntityId: action.remediationId });
    }
  }
  state.evidenceChain = chain;
  return chain;
}

function preserveGeneratedFlags(previousItems = [], nextItems = [], idKey) {
  const previousById = new Map(previousItems.map((item) => [item[idKey], item]));
  return nextItems.map((item) => {
    const previous = previousById.get(item[idKey]);
    if (!previous) return item;
    if (previous.reviewedAt || previous.reviewedBy) return { ...item, reviewedAt: previous.reviewedAt, reviewedBy: previous.reviewedBy };
    if (["stale", "provisional"].includes(previous.status)) return { ...item, status: previous.status, staleReason: previous.staleReason, provisional: previous.provisional };
    if (previous.provisional) return { ...item, provisional: true };
    return item;
  });
}

function recomputeState(state) {
  hydrateStateDefaults(state);
  for (const task of state.tasks || []) deriveTaskState(task);
  state.gapItems = preserveGeneratedFlags(state.gapItems, calculateGaps(state), "gapId");
  state.remediationActions = preserveGeneratedFlags(state.remediationActions, generateRemediationActions(state.gapItems, state.regulatoryObligations), "remediationId");
  rebuildEvidenceChain(state);
  state.qualityChecks = runQualityChecks(state);
  return state;
}

function hydrateStateDefaults(state) {
  state.meta ||= {};
  state.meta.llmMode = llmConfig.mode;
  state.meta.llmProvider = llmConfig.provider;
  state.meta.llmModel = llmConfig.model;
  state.meta.llmBaseUrlConfigured = llmConfig.baseUrlConfigured;
  state.meta.llmApiKeyConfigured = llmConfig.apiKeyConfigured;
  state.meta.llmHealth ||= {
    status: llmConfig.mode === "external" ? "configured" : "demo",
    provider: llmConfig.provider,
    model: llmConfig.model,
    checkedAt: new Date().toISOString()
  };
  state.homeModules ||= extensionHomeModules;
  state.skillDefinitions ||= state.skillManifests || skillRegistry;
  state.skillManifests ||= skillRegistry;
  state.agentSessions ||= [];
  state.agentMessages ||= [];
  state.stepRuns ||= [];
  state.skillRuns ||= [];
  state.reviewDecisions ||= [];
  state.reviewRecords ||= state.reviewDecisions;
  state.evidence ||= [];
  state.regulationClauses ||= (state.regulatoryObligations || []).map((obligation) => ({
    clauseId: obligation.clauseId,
    documentId: obligation.documentId,
    clauseNumber: obligation.clauseNumber,
    chapterTitle: "监管要求",
    title: obligation.object,
    originalText: obligation.originalText,
    pageLocator: obligation.sourceEvidence?.[0]?.sourceLocator || obligation.clauseNumber,
    obligationIds: [obligation.obligationId],
    sourceEvidence: obligation.sourceEvidence
  }));
  state.sourceEvidence ||= state.evidence || [];
  state.evidenceChain ||= [];
  return state;
}

function normalizeStatus(status) {
  if (status === true || status === "enabled" || status === "active") return { enabled: true, status: "active" };
  if (status === false || status === "disabled" || status === "inactive") return { enabled: false, status: "disabled" };
  return null;
}

function cleanFileName(fileName = "uploaded.txt") {
  return String(fileName)
    .normalize("NFKC")
    .replace(/[\\/]/g, "_")
    .replace(/[^\p{Letter}\p{Number}._ -]/gu, "_")
    .slice(0, 120) || "uploaded.txt";
}

function validateUpload({ fileName, size = 0, mimeType = "" }, allowedExtensions) {
  const safeName = cleanFileName(fileName);
  const extension = safeName.includes(".") ? safeName.split(".").pop().toLowerCase() : "";
  if (!allowedExtensions.includes(extension)) throw new Error(`Unsupported file extension: .${extension || "unknown"}`);
  if (Number(size) > 20 * 1024 * 1024) throw new Error("File exceeds the 20MB demo limit");
  const normalizedMime = String(mimeType || "");
  if (normalizedMime && !/pdf|word|officedocument|text|markdown|json|spreadsheet|octet-stream/i.test(normalizedMime)) {
    throw new Error("Unsupported MIME type");
  }
  return { safeName, extension };
}

function collectStepEvidenceIds(state, step) {
  if (step.skill === "regulatory-identification") return (state.regulatoryDocuments[0]?.sourceEvidence || []).map((item) => item.evidenceId);
  if (step.skill === "regulatory-decomposer") return (state.regulatoryObligations || []).flatMap((item) => (item.sourceEvidence || []).map((ev) => ev.evidenceId)).slice(0, 20);
  if (step.skill === "regulatory-mapping") return (state.mappingLinks || []).flatMap((item) => (item.evidence || []).map((ev) => ev.evidenceId));
  if (step.skill === "regulation-gap-analysis") return (state.gapItems || []).flatMap((item) => (item.sourceEvidence || []).map((ev) => ev.evidenceId)).slice(0, 40);
  if (step.skill === "remediation-implementation") return (state.remediationActions || []).flatMap((item) => item.sourceEvidenceIds || []).slice(0, 40);
  return [];
}

function recordSkillExecution(state, { task, step, sessionId = null, status = step.status, error = null }) {
  hydrateStateDefaults(state);
  const now = new Date().toISOString();
  const sourceEvidenceIds = [...new Set(collectStepEvidenceIds(state, step))];
  const stepRunId = nextId("STEP-RUN", state.stepRuns, "stepRunId");
  const skillRunId = nextId("SKILL-RUN", state.skillRuns, "skillRunId");
  const stepRun = {
    stepRunId,
    taskId: task.taskId,
    stepId: step.stepId,
    skill: step.skill,
    skillRunId,
    sessionId,
    inputSnapshot: {
      taskId: task.taskId,
      mode: taskMode(task),
      contextDocumentId: task.targetDocumentId || "REG-PBOC-2026-004",
      inputs: step.inputs || []
    },
    outputSnapshot: {
      outputs: step.outputs || [],
      status,
      currentStep: task.currentStep
    },
    startedAt: step.startedAt || now,
    completedAt: ["completed", "review_required", "provisional", "blocked", "failed"].includes(status) ? now : null,
    status,
    error,
    retryCount: step.retryCount || 0,
    sourceEvidenceIds,
    artifactIds: (task.artifacts || []).map((artifact) => artifact.artifactId),
    reviewStatus: status === "review_required" ? "pending_review" : "not_required",
    version: task.version || 1
  };
  const skillRun = {
    skillRunId,
    taskId: task.taskId,
    stepRunId,
    stepId: step.stepId,
    skillId: step.skill,
    sessionId,
    inputSnapshot: stepRun.inputSnapshot,
    outputSnapshot: stepRun.outputSnapshot,
    startedAt: stepRun.startedAt,
    completedAt: stepRun.completedAt,
    status,
    error,
    retryCount: stepRun.retryCount,
    sourceEvidenceIds,
    artifactIds: stepRun.artifactIds,
    reviewStatus: stepRun.reviewStatus,
    version: stepRun.version
  };
  state.stepRuns.unshift(stepRun);
  state.skillRuns.unshift(skillRun);
  step.lastStepRunId = stepRunId;
  step.lastSkillRunId = skillRunId;
  return { stepRun, skillRun };
}

function markAffectedDownstreamStale(state, mappingId, reason) {
  const affectedGaps = (state.gapItems || []).filter((gap) => gap.mappingId === mappingId);
  const affectedGapIds = new Set(affectedGaps.map((gap) => gap.gapId));
  for (const gap of affectedGaps) {
    gap.status = "stale";
    gap.staleReason = reason;
  }
  for (const action of state.remediationActions || []) {
    if (action.mappingId === mappingId || affectedGapIds.has(action.gapId)) {
      action.status = "stale";
      action.staleReason = reason;
    }
  }
  const task = activeTask(state);
  if (task) {
    for (const skillId of ["regulation-gap-analysis", "remediation-implementation"]) {
      const step = task.steps.find((item) => item.skill === skillId);
      if (step && step.status === "completed") {
        step.status = "stale";
        step.blockingReason = reason;
      }
    }
    deriveTaskState(task);
    touchTask(task);
  }
  return { affectedGapIds: [...affectedGapIds] };
}

function clausesForRegulation(state, documentId) {
  return (state.regulationClauses || []).filter((clause) => clause.documentId === documentId);
}

function obligationsForRegulation(state, documentId) {
  return (state.regulatoryObligations || []).filter((item) => item.documentId === documentId);
}

function mappingsForRegulation(state, documentId) {
  const obligationIds = new Set(obligationsForRegulation(state, documentId).map((item) => item.obligationId));
  return (state.mappingLinks || []).filter((item) => obligationIds.has(item.obligationId));
}

function gapsForRegulation(state, documentId) {
  const obligationIds = new Set(obligationsForRegulation(state, documentId).map((item) => item.obligationId));
  return (state.gapItems || []).filter((item) => obligationIds.has(item.obligationId));
}

export async function getSnapshot() {
  return updateState((state) => {
    recomputeState(state);
    return {
      ...state,
      gapSummary: summarizeGaps(state.gapItems)
    };
  });
}

export async function createTask(command, options = {}) {
  return updateState((state) => {
    const taskNumber = state.tasks.length + 1;
    const taskId = `TASK-2026-${String(taskNumber).padStart(4, "0")}`;
    const intent = routeIntent(command);
    if (options.runMode) intent.runMode = options.runMode;
    const plan = buildPlan(intent, taskId);
    const waitingForInput = plan.preflightChecks.some((check) => check.status === "missing");
    const task = {
      taskId,
      name: intent.executionMode === "mapping-only" ? "制度映射专项任务" : intent.executionMode === "gap-only" ? "Gap 分析专项任务" : "外规内化完整任务",
      goal: intent.goal,
      command,
      scenario: intent.scenario,
      runMode: intent.runMode || "strict",
      reportMode: intent.runMode === "draft" ? "draft" : "formal",
      targetDocumentId: intent.targetDocument,
      policyScope: options.policyScope || intent.internalPolicyLibrary,
      owner: options.owner || "合规经理",
      autoGenerateReport: options.autoGenerateReport ?? false,
      status: waitingForInput ? "blocked" : "queued",
      currentStep: waitingForInput ? "input-check" : plan.steps[0]?.skill,
      progress: waitingForInput ? 5 : 0,
      project: "某股份制银行托管业务内控提升",
      dataEnvironment: "Demo Sandbox / 脱敏制度库",
      requestedOutputs: plan.requestedOutputs,
      plan,
      steps: buildWorkflowSteps(plan),
      blockingReason: waitingForInput ? "缺少内规制度库，不能进入制度映射和 Gap 结论。" : "",
      pendingHumanActions: waitingForInput ? ["上传或选择内规制度库"] : [],
      artifacts: [],
      reportStatus: "not_generated",
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.tasks.unshift(task);
    state.activeTaskId = taskId;
    state.taskRuns.unshift({
      taskRunId: `RUN-2026-${String(state.taskRuns.length + 1).padStart(4, "0")}`,
      taskId,
      runMode: task.runMode,
      status: task.status,
      startedAt: new Date().toISOString(),
      completedAt: null
    });
    addEvent(state, taskId, waitingForInput ? "blocked" : "queued", waitingForInput ? "任务已理解，但缺少内规制度库，进入输入阻塞。" : "任务已转化为结构化计划。");
    appendAudit(state, { taskId, entityType: "task", entityId: taskId, action: "created", actor: "Demo User", before: null, after: task.status });
    recomputeState(state);
    return { task, intent, plan };
  });
}

export async function listRegulations() {
  return updateState((state) => {
    recomputeState(state);
    return {
      regulations: state.regulatoryDocuments,
      total: state.regulatoryDocuments.length
    };
  });
}

export async function getRegulation(documentId) {
  return updateState((state) => {
    recomputeState(state);
    const regulation = state.regulatoryDocuments.find((item) => item.documentId === documentId);
    if (!regulation) throw new Error("Regulation not found");
    return {
      regulation,
      chapters: [...new Set(clausesForRegulation(state, documentId).map((clause) => clause.chapterTitle))].map((title, index) => ({
        chapterId: `${documentId}-CH-${index + 1}`,
        title,
        clauseCount: clausesForRegulation(state, documentId).filter((clause) => clause.chapterTitle === title).length
      })),
      clauses: clausesForRegulation(state, documentId),
      obligations: obligationsForRegulation(state, documentId),
      mappings: mappingsForRegulation(state, documentId),
      gaps: gapsForRegulation(state, documentId),
      remediationActions: state.remediationActions.filter((action) => gapsForRegulation(state, documentId).some((gap) => gap.gapId === action.gapId)),
      evidence: regulation.sourceEvidence || []
    };
  });
}

export async function getEvidence(evidenceId) {
  return updateState((state) => {
    recomputeState(state);
    const records = (state.evidenceChain || []).filter((item) => item.evidenceId === evidenceId);
    const evidence = records[0] || (state.evidence || []).find((item) => item.evidenceId === evidenceId);
    if (!evidence) throw new Error("Evidence not found");
    return {
      evidence: normalizeEvidenceRecord(evidence),
      usedBy: records.map((item) => ({
        entityType: item.usedByEntityType,
        entityId: item.usedByEntityId
      }))
    };
  });
}

export async function uploadRegulation(body) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const { safeName, extension } = validateUpload(body, ["pdf", "docx", "txt", "md"]);
    if (state.regulatoryDocuments.some((doc) => doc.sourceFileName === safeName || doc.title === body.title)) {
      throw new Error("Duplicate regulation file");
    }
    const documentId = `REG-UP-${String(state.regulatoryDocuments.length + 1).padStart(3, "0")}`;
    const evidenceId = `EV-UP-${String((state.evidence || []).length + 1).padStart(3, "0")}`;
    const document = {
      documentId,
      title: body.title || safeName.replace(/\.[^.]+$/, ""),
      sourceFileName: safeName,
      documentNumber: body.documentNumber || "待识别",
      regulator: body.regulator || "待识别",
      publishDate: body.publishDate || new Date().toISOString().slice(0, 10),
      effectiveDate: body.effectiveDate || "待识别",
      documentType: body.documentType || extension.toUpperCase(),
      fileType: extension.toUpperCase(),
      businessCategory: body.businessCategory || "待分类",
      status: "解析中",
      sourceUrl: body.sourceUrl || "上传文件",
      applicableScope: "待监管识别确认",
      summary: "演示模式：文件已通过扩展名、大小和 MIME 校验，等待正式解析器接入。",
      sourceStatus: "uploaded_pending_parse",
      contentCompleteness: body.content ? "text_available" : "binary_preserved",
      businessRelevance: "pending",
      isDemo: false,
      sourceEvidence: [
        {
          evidenceId,
          sourceType: "upload",
          sourceName: safeName,
          sourceLocator: "uploaded-file",
          capturedAt: new Date().toISOString(),
          excerpt: String(body.content || "上传文件原文已保留，当前演示环境未启用二进制全文解析。").slice(0, 500),
          isDemo: false
        }
      ]
    };
    state.regulatoryDocuments.unshift(document);
    state.evidence.unshift(document.sourceEvidence[0]);
    state.sourceEvidence = state.evidence;
    appendAudit(state, { entityType: "regulation", entityId: documentId, action: "uploaded", actor: "Demo User", before: null, after: safeName });
    addEvent(state, state.activeTaskId, "queued", `外规 ${safeName} 已上传并进入解析队列。`, "Document Intake");
    return { regulation: document, demoMode: true };
  });
}

export async function scanRegulations(body = {}) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const lookbackDays = Number(body.lookbackDays || 7);
    const createdAt = new Date().toISOString();
    const event = addEvent(state, state.activeTaskId, "running", `演示模式扫描最近 ${lookbackDays} 天监管新规，已复用内置官方样例。`, "Regulatory Scanner");
    return {
      mode: "demo",
      lookbackDays,
      scannedAt: createdAt,
      event,
      regulations: state.regulatoryDocuments.slice(0, 5),
      notice: "演示结果，不代表真实模型分析。配置 LLM_API_KEY 和正式抓取源后可切换真实扫描。"
    };
  });
}

export async function listPolicies() {
  return updateState((state) => {
    recomputeState(state);
    return {
      policies: state.internalPolicies,
      total: state.internalPolicies.length
    };
  });
}

export async function getPolicy(policyId) {
  return updateState((state) => {
    recomputeState(state);
    const policy = state.internalPolicies.find((item) => item.policyId === policyId);
    if (!policy) throw new Error("Policy not found");
    const clauses = state.internalPolicyClauses.filter((clause) => clause.policyId === policyId);
    const mappings = state.mappingLinks.filter((mapping) => clauses.some((clause) => clause.internalClauseId === mapping.internalClauseId));
    const obligationIds = new Set(mappings.map((mapping) => mapping.obligationId));
    const gaps = state.gapItems.filter((gap) => obligationIds.has(gap.obligationId));
    return {
      policy,
      chapters: [...new Set(clauses.map((clause) => clause.clauseTitle))].map((title, index) => ({
        chapterId: `${policyId}-CH-${index + 1}`,
        title,
        clauseCount: clauses.filter((clause) => clause.clauseTitle === title).length
      })),
      clauses,
      tags: policy.tags,
      mappings,
      gaps,
      relatedRegulations: state.regulatoryDocuments.filter((document) => mappings.some((mapping) => obligationsForRegulation(state, document.documentId).some((obligation) => obligation.obligationId === mapping.obligationId))),
      revisionHistory: [
        { version: policy.policyVersion, date: policy.effectiveDate, summary: "当前有效版本" },
        { version: "上一版", date: "2025-01-15", summary: "年度制度后评价修订" }
      ]
    };
  });
}

export async function uploadPolicy(body) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const { safeName, extension } = validateUpload(body, ["pdf", "docx", "txt", "md"]);
    if (state.internalPolicies.some((policy) => policy.sourceFileName === safeName || policy.policyTitle === body.title)) {
      throw new Error("Duplicate policy file");
    }
    const policyId = `POL-UP-${String(state.internalPolicies.length + 1).padStart(3, "0")}`;
    const policy = {
      policyId,
      policyCode: `${policyId}-2026`,
      policyTitle: body.title || safeName.replace(/\.[^.]+$/, ""),
      title: body.title || safeName.replace(/\.[^.]+$/, ""),
      level: body.level || "管理办法",
      businessDomain: body.businessDomain || "待识别",
      responsibleDepartment: body.responsibleDepartment || "待分配",
      policyVersion: body.version || "1.0",
      version: body.version || "1.0",
      department: body.responsibleDepartment || "待分配",
      effectiveDate: body.effectiveDate || new Date().toISOString().slice(0, 10),
      status: "parsing",
      tags: [extension.toUpperCase(), "上传制度"],
      sourceFileName: safeName,
      isDemo: false
    };
    const clauseId = `IC-UP-${String(state.internalPolicyClauses.length + 1).padStart(3, "0")}`;
    const clause = {
      internalClauseId: clauseId,
      policyId,
      policyTitle: policy.policyTitle,
      policyVersion: policy.policyVersion,
      department: policy.department,
      effectiveDate: policy.effectiveDate,
      clauseNumber: "第1条",
      clauseTitle: "上传解析片段",
      clauseText: String(body.content || "演示模式：已保留原始文件，正式解析器接入后按章节和条款切分。").slice(0, 500),
      tags: { system: policy.tags, product: ["上传"], control: ["待解析"], risk: ["待评估"], penalty: [], problem: [] },
      expired: false,
      isDemo: false
    };
    state.internalPolicies.unshift(policy);
    state.internalPolicyClauses.unshift(clause);
    appendAudit(state, { entityType: "policy", entityId: policyId, action: "uploaded", actor: "Demo User", before: null, after: safeName });
    addEvent(state, state.activeTaskId, "queued", `内部制度 ${safeName} 已上传并进入条款解析队列。`, "Policy Intake");
    return { policy, clause, demoMode: true };
  });
}

export async function runTask(taskId) {
  return updateState((state) => {
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    const mode = taskMode(task);
    if (task.status === "blocked" && task.currentStep === "input-check") {
      addEvent(state, task.taskId, "blocked", "输入检查未通过：缺少内规制度库。");
      return { task, blocked: true };
    }
    task.status = "running";
    task.progress = Math.max(task.progress, 18);
    task.blockingReason = "";
    addEvent(state, task.taskId, "running", "开始执行任务计划，按 Skill 前置条件校验输入。");
    for (const step of task.steps) {
      step.status = "running";
      step.progress = 50;
      step.startedAt = step.startedAt || new Date().toISOString();
      if (step.skill === "regulatory-identification") {
        step.outputs = ["RegulatoryDocument: REG-PBOC-2026-004", "EvidenceReference: 4"];
        step.status = "completed";
        step.progress = 100;
        addEvent(state, task.taskId, "completed", "监管识别完成：官方来源、发布日期、生效日期和原文完整性已记录。");
      } else if (step.skill === "regulatory-decomposer") {
        step.outputs = [`RegulatoryObligation: ${state.regulatoryObligations.length}`];
        step.status = "completed";
        step.progress = 100;
        addEvent(state, task.taskId, "completed", `监管解读完成：已识别 ${state.regulatoryObligations.length} 条监管义务。`);
      } else if (step.skill === "regulatory-mapping") {
        const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
        step.outputs = [`MappingLink: ${state.mappingLinks.length}`, `PendingReview: ${pending.length}`];
        if (pending.length > 0) {
          step.status = "review_required";
          step.progress = 60;
          task.status = mode === "draft" ? "provisional" : "review_required";
          task.currentStep = "regulatory-mapping";
          task.blockingReason =
            mode === "draft"
              ? `${pending.length} 条低置信度映射未复核；后续结果仅为临时草稿。`
              : `${pending.length} 条低置信度或版本冲突映射等待人工复核。`;
          task.pendingHumanActions = ["复核低置信度映射", "确认或排除候选内规条款"];
          addEvent(state, task.taskId, mode === "draft" ? "provisional" : "review_required", `制度映射发现 ${pending.length} 条待复核项。${mode === "draft" ? "草稿模式继续生成临时结果。" : "Gap 分析已暂停。"}`);
          recordSkillExecution(state, { task, step, status: step.status });
          if (mode !== "draft") break;
          continue;
        }
        step.status = "completed";
        step.progress = 100;
        addEvent(state, task.taskId, "completed", "制度映射完成，所有候选已复核。");
      } else if (step.skill === "regulation-gap-analysis") {
        recomputeState(state);
        step.outputs = [`GapItem: ${state.gapItems.length}`];
        const hasPending = state.mappingLinks.some((mapping) => mapping.decision === "manual_review_required");
        step.status = mode === "draft" && hasPending ? "provisional" : "completed";
        step.progress = step.status === "provisional" ? 70 : 100;
        for (const gap of state.gapItems) {
          gap.provisional = step.status === "provisional";
          if (gap.provisional) gap.status = "provisional";
        }
        addEvent(state, task.taskId, step.status, step.status === "provisional" ? "Gap 分析已生成临时草稿，待复核后需重算。" : "Gap 分析完成，结果已基于确认映射重新计算。");
      } else if (step.skill === "remediation-implementation") {
        recomputeState(state);
        step.outputs = [`RemediationAction: ${state.remediationActions.length}`];
        const hasProvisionalGap = state.gapItems.some((gap) => gap.provisional || gap.status === "provisional");
        step.status = mode === "draft" && hasProvisionalGap ? "provisional" : "completed";
        step.progress = step.status === "provisional" ? 70 : 100;
        for (const action of state.remediationActions) {
          action.provisional = step.status === "provisional";
          if (action.provisional) action.status = "provisional";
        }
        addEvent(state, task.taskId, step.status, step.status === "provisional" ? "整改落地已生成临时草稿，正式报告仍需复核。" : "整改落地完成，已生成四维整改行动。");
      }
      step.completedAt = step.status === "completed" ? new Date().toISOString() : step.completedAt;
      recordSkillExecution(state, { task, step, status: step.status });
    }
    if (task.steps.every((step) => step.status === "completed")) {
      task.status = "completed";
      task.progress = 100;
      task.currentStep = "delivery";
      task.blockingReason = "";
      task.pendingHumanActions = [];
      addEvent(state, task.taskId, "completed", "任务完成，等待生成或刷新交付成果。");
    }
    deriveTaskState(task);
    touchTask(task);
    appendAudit(state, { taskId: task.taskId, entityType: "task", entityId: task.taskId, action: "run", actor: "Demo User", before: "queued", after: task.status });
    recomputeState(state);
    return { task };
  });
}

export async function listInternalizationTasks() {
  return updateState((state) => {
    recomputeState(state);
    return { tasks: state.tasks, activeTaskId: state.activeTaskId };
  });
}

export async function getInternalizationTask(taskId) {
  return updateState((state) => {
    recomputeState(state);
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    return {
      task,
      stepRuns: task.steps,
      regulation: state.regulatoryDocuments.find((item) => item.documentId === "REG-PBOC-2026-004"),
      policies: state.internalPolicies,
      mappings: state.mappingLinks,
      gaps: state.gapItems,
      remediationActions: state.remediationActions,
      artifacts: state.artifacts.filter((artifact) => !artifact.taskId || artifact.taskId === taskId),
      reviewRecords: state.reviewDecisions,
      messages: state.agentMessages.filter((message) => state.agentSessions.some((session) => session.taskId === taskId && session.sessionId === message.sessionId))
    };
  });
}

export async function runTaskStep(taskId, stepId) {
  return updateState((state) => {
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    const mode = taskMode(task);
    const step = task.steps.find((item) => item.stepId === stepId || item.skill === stepId);
    if (!step) throw new Error("Step not found");
    step.status = "running";
    step.progress = 50;
    step.startedAt = step.startedAt || new Date().toISOString();
    addEvent(state, taskId, "running", `${step.name} 已开始执行。`);
    if (step.skill === "regulatory-mapping") {
      const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
      step.outputs = [`MappingRecord: ${state.mappingLinks.length}`, `PendingReview: ${pending.length}`];
      step.status = pending.length ? "review_required" : "completed";
      step.progress = pending.length ? 60 : 100;
      task.status = pending.length ? (mode === "draft" ? "provisional" : "review_required") : "running";
      task.currentStep = step.skill;
      task.blockingReason = pending.length ? `${pending.length} 条低置信度映射等待人工复核。${mode === "draft" ? "后续结果可作为临时草稿。" : ""}` : "";
    } else {
      if (step.skill === "regulation-gap-analysis") {
        const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
        if (pending.length && mode !== "draft") {
          step.status = "blocked";
          step.progress = 0;
          step.blockingReason = "严格模式：低置信度映射复核完成前不可运行正式 Gap 分析。";
          deriveTaskState(task);
          recordSkillExecution(state, { task, step, status: step.status });
          touchTask(task);
          return { task, step };
        }
        recomputeState(state);
        for (const gap of state.gapItems) {
          gap.provisional = pending.length > 0;
          if (gap.provisional) gap.status = "provisional";
        }
      }
      if (step.skill === "remediation-implementation") {
        const provisional = state.gapItems.some((gap) => gap.provisional || gap.status === "provisional" || gap.reviewStatus === "mapping_review_required");
        if (provisional && mode !== "draft") {
          step.status = "blocked";
          step.progress = 0;
          step.blockingReason = "严格模式：Gap 复核完成前不可运行正式整改落地。";
          deriveTaskState(task);
          recordSkillExecution(state, { task, step, status: step.status });
          touchTask(task);
          return { task, step };
        }
        recomputeState(state);
        for (const action of state.remediationActions) {
          action.provisional = provisional;
          if (action.provisional) action.status = "provisional";
        }
      }
      step.outputs = step.outputs?.length ? step.outputs : ["structured output saved"];
      step.status = mode === "draft" && (step.skill === "regulation-gap-analysis" || step.skill === "remediation-implementation") && state.mappingLinks.some((mapping) => mapping.decision === "manual_review_required") ? "provisional" : "completed";
      step.progress = step.status === "provisional" ? 70 : 100;
      step.completedAt = step.status === "completed" ? new Date().toISOString() : step.completedAt;
      task.status = "running";
      task.currentStep = step.skill;
    }
    deriveTaskState(task);
    recordSkillExecution(state, { task, step, status: step.status });
    touchTask(task);
    appendAudit(state, { taskId, entityType: "workflowStep", entityId: step.stepId, action: "step_run", actor: "Demo User", before: null, after: step.status });
    recomputeState(state);
    return { task, step };
  });
}

export async function updateSkillDefinition(skillId, patch) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const skill = state.skillManifests.find((item) => item.id === skillId);
    if (!skill) throw new Error("Skill not found");
    const statusPatch = normalizeStatus(patch.enabled ?? patch.status);
    if (!statusPatch) throw new Error("Invalid skill status");
    const before = { enabled: skill.enabled, status: skill.status };
    skill.enabled = statusPatch.enabled;
    skill.status = statusPatch.status;
    state.skillDefinitions = state.skillManifests;
    appendAudit(state, { entityType: "skill", entityId: skillId, action: "status_updated", actor: "Demo User", before, after: statusPatch });
    return { skill };
  });
}

export async function createAgentSession(context = {}) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const normalized = normalizeAgentContext(context);
    const session = {
      sessionId: nextId("SES", state.agentSessions, "sessionId"),
      userId: normalized.userId || "demo",
      title: normalized.title || "监管问答会话",
      contextType: normalized.contextType,
      contextId: normalized.contextId,
      taskId: normalized.taskId || null,
      activeModule: normalized.activeModule || "home",
      activeSkill: normalized.activeSkill || null,
      regulationId: normalized.regulationId || null,
      policyIds: normalized.policyId ? [normalized.policyId] : normalized.policyIds || [],
      clauseId: normalized.clauseId || null,
      mappingId: normalized.mappingId || null,
      gapId: normalized.gapId || null,
      toolCalls: [],
      citations: [],
      actions: [],
      generatedArtifacts: [],
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    state.agentSessions.unshift(session);
    return { session };
  });
}

function normalizeAgentContext(context = {}) {
  const contextType = context.contextType || moduleToContextType(context.activeModule) || "home";
  return {
    ...context,
    activeModule: context.activeModule || contextTypeToModule(contextType),
    contextType,
    contextId: context.contextId || context.regulationId || context.policyId || context.taskId || context.mappingId || context.gapId || null,
    taskId: context.taskId || context.activeTaskId || null,
    clauseId: context.clauseId || context.selectedClauseId || context.regulationClauseId || context.policyClauseId || null,
    mappingId: context.mappingId || context.selectedMappingId || null,
    gapId: context.gapId || context.selectedGapId || null
  };
}

function moduleToContextType(module) {
  if (module === "regulations") return "regulation";
  if (module === "policies") return "policy";
  if (module === "internalization") return "task";
  return module || "home";
}

function contextTypeToModule(contextType) {
  if (contextType === "regulation") return "regulations";
  if (contextType === "policy") return "policies";
  if (contextType === "task" || contextType === "mapping" || contextType === "gap" || contextType === "remediation") return "internalization";
  return contextType || "home";
}

function evidenceIdsFrom(records = []) {
  return [
    ...new Set(
      records.flatMap((record) => [
        ...(record?.sourceEvidence || []).map((item) => item.evidenceId),
        ...(record?.evidence || []).map((item) => item.evidenceId),
        ...(record?.sourceEvidenceIds || [])
      ]).filter(Boolean)
    )
  ];
}

function clauseNumberFromText(text) {
  const match = String(text || "").match(/第([一二三四五六七八九十百0-9]+)条/);
  return match ? `第${match[1]}条` : "";
}

function findClause(state, session, text) {
  const documentId = session.regulationId || state.regulatoryDocuments[0]?.documentId;
  const requestedNumber = clauseNumberFromText(text);
  const clauses = (state.regulationClauses || []).filter((item) => !documentId || item.documentId === documentId);
  if (requestedNumber) return clauses.find((item) => item.clauseNumber === requestedNumber) || clauses.find((item) => item.originalText?.includes(requestedNumber)) || clauses[0];
  return clauses.find((item) => item.clauseId === session.clauseId) || clauses[0];
}

function buildAgentContext(state, session, text) {
  const task = activeTask(state, session.taskId) || activeTask(state);
  const regulation = state.regulatoryDocuments.find((item) => item.documentId === session.regulationId) || state.regulatoryDocuments[0];
  const clause = findClause(state, { ...session, regulationId: session.regulationId || regulation?.documentId }, text);
  const obligationIds = new Set([...(clause?.obligationIds || []), ...(state.regulatoryObligations || []).filter((item) => item.clauseId === clause?.clauseId).map((item) => item.obligationId)]);
  const obligations = (state.regulatoryObligations || []).filter((item) => obligationIds.size ? obligationIds.has(item.obligationId) : item.documentId === regulation?.documentId).slice(0, 8);
  const policy = state.internalPolicies.find((item) => (session.policyIds || []).includes(item.policyId)) || state.internalPolicies[0];
  const policyClauses = (state.internalPolicyClauses || []).filter((item) => item.policyId === policy?.policyId).slice(0, 8);
  const mapping = state.mappingLinks.find((item) => item.mappingId === session.mappingId) || state.mappingLinks.find((item) => obligations.some((obligation) => obligation.obligationId === item.obligationId)) || state.mappingLinks.find((item) => item.decision === "manual_review_required") || state.mappingLinks[0];
  const mappings = (state.mappingLinks || []).filter((item) => {
    if (session.mappingId) return item.mappingId === session.mappingId;
    if ((session.policyIds || []).length) return policyClauses.some((clauseItem) => clauseItem.internalClauseId === item.internalClauseId);
    return obligations.some((obligation) => obligation.obligationId === item.obligationId) || item.regulationId === regulation?.documentId;
  }).slice(0, 8);
  const gap = state.gapItems.find((item) => item.gapId === session.gapId) || state.gapItems.find((item) => item.mappingId === mapping?.mappingId) || state.gapItems[0];
  const gaps = (state.gapItems || []).filter((item) => {
    if (session.gapId) return item.gapId === session.gapId;
    if (mappings.length) return mappings.some((link) => link.mappingId === item.mappingId || link.obligationId === item.obligationId);
    return item.obligationId && obligations.some((obligation) => obligation.obligationId === item.obligationId);
  }).slice(0, 8);
  const remediations = (state.remediationActions || []).filter((item) => gaps.some((gapItem) => gapItem.gapId === item.gapId) || item.gapId === gap?.gapId).slice(0, 8);
  const evidenceIds = [
    ...new Set([
      ...evidenceIdsFrom([regulation, clause, ...obligations, ...mappings, ...gaps, ...remediations]),
      ...(mapping?.evidence || []).map((item) => item.evidenceId).filter(Boolean)
    ])
  ].slice(0, 8);
  return { task, regulation, clause, obligations, policy, policyClauses, mapping, mappings, gap, gaps, remediations, evidenceIds };
}

function action(label, kind, payload = {}) {
  return { label, kind, ...payload };
}

function skillToolDefinition(skillId) {
  const skill = getSkill(skillId);
  return {
    id: skillId,
    displayName: skill?.displayName || skillId,
    description: skill?.description || "",
    inputSchema: skill?.input_schema || {},
    outputSchema: skill?.output_schema || skill?.outputSchema || [],
    allowedContextTypes: ["home", "regulation", "policy", "task", "mapping", "gap", "remediation"],
    requiresConfirmation: ["regulatory-identification", "remediation-implementation"].includes(skillId),
    supportsPartialExecution: skillId !== "regulatory-identification" || true,
    executor: skill?.executor || { type: "demo-orchestrator" }
  };
}

function buildExecutionPlanReply({ intent, text, ctx }) {
  const skillNames = (intent.skillSequence?.length ? intent.skillSequence : [intent.selectedSkill]).map((id) => getSkill(id)?.displayName || id);
  return {
    content: [
      "这类请求会产生批量结果或改变任务状态，我先给出执行计划，暂不自动跳转或运行。",
      "",
      `将执行：${skillNames.join(" → ")}。`,
      `当前上下文：${ctx.regulation?.title || "当前外规"}${ctx.policy ? `；制度：${ctx.policy.policyTitle}` : ""}${ctx.task ? `；任务状态：${ctx.task.status}` : ""}。`,
      "预计产出监管义务、制度映射、Gap 结论、整改建议及待复核清单。低置信度映射会进入人工复核，不直接生成正式结论。"
    ].join("\n"),
    progress: ["已识别为执行类请求", "已读取当前上下文", "等待用户确认后再创建或运行任务"],
    citations: ctx.evidenceIds,
    actions: [
      action("确认执行", "create-task", { command: text || intent.goal }),
      action("仅预览分析", "send-prompt", { prompt: `仅预览：${text}` }),
      action("取消", "clear-input")
    ],
    structuredResult: { type: "confirmation_request", tools: skillNames }
  };
}

function lastAssistant(messages = []) {
  return [...messages].reverse().find((message) => message.role === "assistant");
}

function ordinalIndex(text) {
  if (/第二|第2|二项|2[）.)、]/.test(text)) return 1;
  if (/第三|第3|三项|3[）.)、]/.test(text)) return 2;
  if (/第四|第4|四项|4[）.)、]/.test(text)) return 3;
  if (/第五|第5|五项|5[）.)、]/.test(text)) return 4;
  if (/第一|第1|一项|1[）.)、]/.test(text)) return 0;
  return -1;
}

function resolveConversationReference(text, messages = []) {
  const previous = lastAssistant(messages);
  const focusItems = previous?.structuredContent?.focusItems || previous?.structuredResult?.focusItems || [];
  const index = ordinalIndex(text);
  if (index >= 0 && focusItems[index]) {
    return {
      type: focusItems[index].type || "topic",
      id: focusItems[index].id,
      title: focusItems[index].topic || focusItems[index].title,
      sourceMessageId: previous.messageId,
      reason: `用户提到第${index + 1}项`
    };
  }
  if (/它|这个|这项|上述|前面|该项|其/.test(text)) {
    const preferred =
      focusItems.find((item) => item.gapId || item.mappingId || item.type === "gap" || item.type === "mapping") ||
      focusItems[0];
    if (preferred) {
      return {
        type: preferred.type || "topic",
        id: preferred.gapId || preferred.mappingId || preferred.id,
        title: preferred.topic || preferred.title,
        sourceMessageId: previous?.messageId,
        reason: "用户使用指代词"
      };
    }
    const entities = previous?.structuredContent?.referencedEntities || previous?.structuredResult?.referencedEntities;
    if (entities?.gapId) return { type: "gap", id: entities.gapId, title: entities.gapId, sourceMessageId: previous?.messageId, reason: "用户使用指代词" };
    if (entities?.mappingId) return { type: "mapping", id: entities.mappingId, title: entities.mappingId, sourceMessageId: previous?.messageId, reason: "用户使用指代词" };
  }
  return null;
}

function understandQuestion({ text, intent, session, messages }) {
  const resolved = resolveConversationReference(text, messages);
  const normalizedQuestion = resolved ? `${text}（指代对象：${resolved.title || resolved.id}）` : text;
  const requiredSkills = intent.skillSequence?.length ? intent.skillSequence : [intent.selectedSkill].filter(Boolean);
  const requiredData = [
    session.regulationId || /外规|最新|监管|条款/.test(text) ? "regulations" : "",
    session.policyIds?.length || /制度|内规|覆盖|承接/.test(text) ? "policies" : "",
    /映射|复核|MAP|确认/.test(text) ? "mappings" : "",
    /Gap|差距|不足|风险|整改/.test(text) ? "gaps" : "",
    /整改|修订|起草|控制点|系统/.test(text) ? "remediations" : "",
    "evidence",
    "conversationHistory"
  ].filter(Boolean);
  const latestAmbiguous = /最新|最近/.test(text);
  return {
    normalizedQuestion,
    intent: intent.selectedSkill,
    subIntent: intent.agentBehavior,
    entities: [
      session.regulationId ? { type: "regulation", id: session.regulationId } : null,
      session.policyIds?.[0] ? { type: "policy", id: session.policyIds[0] } : null,
      session.mappingId ? { type: "mapping", id: session.mappingId } : null,
      session.gapId ? { type: "gap", id: session.gapId } : null
    ].filter(Boolean),
    referencedPreviousMessageIds: resolved?.sourceMessageId ? [resolved.sourceMessageId] : [],
    resolvedReferences: resolved ? [resolved] : [],
    requiredData,
    requiredSkills,
    requiresClarification: false,
    clarificationQuestion: latestAmbiguous ? "你希望分析平台当前已收录的最新外规，还是实时扫描最近 7 天监管发布？" : null,
    executionType: intent.agentBehavior
  };
}

function applyResolvedReferencesToContext(context, understanding) {
  const next = { ...context };
  for (const ref of understanding.resolvedReferences || []) {
    if (ref.type === "gap") next.gapId = ref.id;
    if (ref.type === "mapping") next.mappingId = ref.id;
    if (ref.type === "obligation") next.obligationId = ref.id;
  }
  return next;
}

function buildSkillContext(intent, retrieval) {
  return {
    tool: skillToolDefinition(intent.selectedSkill),
    selectedSkill: intent.selectedSkill,
    executionType: intent.agentBehavior,
    outputs: {
      regulations: retrieval.regulations.map((item) => ({
        documentId: item.documentId,
        title: item.title,
        regulator: item.regulator,
        publishDate: item.publishDate,
        effectiveDate: item.effectiveDate,
        summary: item.summary
      })),
      obligations: retrieval.obligations.map((item) => ({
        obligationId: item.obligationId,
        clauseNumber: item.clauseNumber,
        object: item.object,
        action: item.action,
        operatingRequirements: item.operatingRequirements,
        inspectionFocus: item.inspectionFocus
      })),
      mappings: retrieval.mappings.map((item) => ({
        mappingId: item.mappingId,
        obligationId: item.obligationId,
        internalClauseId: item.internalClauseId,
        confidence: item.confidence,
        decision: item.decision,
        scores: item.scores,
        decisionReason: item.decisionReason
      })),
      gaps: retrieval.gaps.map((item) => ({
        gapId: item.gapId,
        satisfaction: item.satisfaction,
        gapType: item.gapType,
        riskLevel: item.riskLevel,
        missingElements: item.missingElements,
        remediationSuggestion: item.remediationSuggestion,
        reviewStatus: item.reviewStatus
      })),
      remediations: retrieval.remediations.map((item) => ({
        remediationId: item.remediationId,
        gapId: item.gapId,
        dimension: item.dimension,
        description: item.description,
        ownerDepartment: item.ownerDepartment,
        targetDate: item.targetDate,
        proposedClause: item.proposedClause,
        acceptanceCriteria: item.acceptanceCriteria
      }))
    }
  };
}

function assemblePromptMessages({ systemPrompt, text, session, understanding, retrieval, skillContext, messages }) {
  const contextText = JSON.stringify({
    pageContext: {
      contextType: session.contextType,
      contextId: session.contextId,
      taskId: session.taskId,
      regulationId: session.regulationId,
      policyIds: session.policyIds,
      mappingId: session.mappingId,
      gapId: session.gapId
    },
    conversationSummary: session.conversationSummary || "",
    queryUnderstanding: understanding,
    retrieval: {
      regulations: retrieval.regulations,
      clauses: retrieval.clauses,
      obligations: retrieval.obligations,
      policies: retrieval.policies,
      policyClauses: retrieval.policyClauses,
      mappings: retrieval.mappings,
      gaps: retrieval.gaps,
      remediations: retrieval.remediations,
      citations: retrieval.citations
    },
    skillContext
  });
  return [
    { role: "system", content: systemPrompt },
    { role: "system", content: `以下为当前页面、检索资料、Skill 结构化输出和引用上下文。只能基于这些资料形成确定性结论：\n${contextText}` },
    ...messages.slice(-12).map((message) => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.content })),
    { role: "user", content: text }
  ];
}

async function collectProviderAnswer(provider, input) {
  let content = "";
  let structuredContent = {};
  for await (const chunk of provider.streamChat(input)) {
    if (chunk.content) content += chunk.content;
    if (chunk.structuredContent) structuredContent = { ...structuredContent, ...chunk.structuredContent };
  }
  return { content, structuredContent };
}

function validateCitations(retrieval, answer) {
  const evidenceIds = retrieval.evidenceIds.slice(0, 8);
  const citationDetails = retrieval.citations.slice(0, 8);
  return {
    citations: evidenceIds,
    citationDetails,
    content: answer.content
  };
}

function summarizeConversation(previousSummary = "", messages = []) {
  const recent = messages.slice(-8).map((item) => `${item.role === "assistant" ? "助手" : "用户"}：${String(item.content || "").slice(0, 90)}`).join(" / ");
  return [previousSummary, recent].filter(Boolean).join(" / ").slice(-1200);
}

async function buildAgentReply({ intent, session, task, state, text }) {
  const skill = getSkill(intent.selectedSkill);
  const allMessages = state.agentMessages.filter((message) => message.sessionId === session.sessionId);
  const context = normalizeAgentContext({
    activeModule: session.activeModule,
    contextType: session.contextType,
    taskId: session.taskId,
    regulationId: session.regulationId,
    policyIds: session.policyIds,
    policyId: session.policyIds?.[0],
    clauseId: session.clauseId,
    mappingId: session.mappingId,
    gapId: session.gapId
  });
  const understanding = understandQuestion({ text, intent, session, messages: allMessages });
  const resolvedContext = applyResolvedReferencesToContext(context, understanding);
  const retrieval = buildRetrievalContext(state, {
    query: understanding.normalizedQuestion,
    context: resolvedContext,
    messages: allMessages
  });
  const ctx = buildAgentContext(state, { ...session, ...resolvedContext }, text);
  if (intent.agentBehavior === "execute") {
    const plan = buildExecutionPlanReply({ intent, text, ctx });
    return {
      activeSkill: intent.selectedSkill,
      resultType: "confirmation_request",
      tool: skillToolDefinition(intent.selectedSkill),
      citationDetails: retrieval.citations,
      structuredContent: { queryUnderstanding: understanding, retrievalSummary: { citations: retrieval.citations } },
      ...plan
    };
  }
  const skillContext = buildSkillContext(intent, retrieval);
  const provider = createLLMProvider(llmConfig);
  const providerInput = {
    question: text,
    systemPrompt: buildSystemPrompt(),
    session,
    task,
    intent,
    understanding,
    retrieval,
    skillContext,
    messages: assemblePromptMessages({
      systemPrompt: buildSystemPrompt(),
      text,
      session,
      understanding,
      retrieval,
      skillContext,
      messages: allMessages
    })
  };
  const providerAnswer = await collectProviderAnswer(provider, providerInput);
  const validated = validateCitations(retrieval, providerAnswer);
  const structuredContent = {
    ...providerAnswer.structuredContent,
    queryUnderstanding: understanding,
    retrievalSummary: {
      regulations: retrieval.regulations.map((item) => item.documentId),
      policies: retrieval.policies.map((item) => item.policyId),
      mappings: retrieval.mappings.map((item) => item.mappingId),
      gaps: retrieval.gaps.map((item) => item.gapId),
      citations: retrieval.citations
    },
    skillContext,
    providerMode: llmConfig.mode
  };
  const actions = [
    ...(/复核|低置信度|阻塞|卡住|MAP-/i.test(text) ? [action("进入复核", "route", { route: "/workspace/review" })] : []),
    ...(intent.selectedSkill === "regulatory-mapping" ? [action("查看完整映射", "route", { route: "/workspace/internalization" }), action("复核低置信度项", "route", { route: "/workspace/review" })] : []),
    ...(intent.selectedSkill === "regulation-gap-analysis" ? [action("进入复核", "route", { route: "/workspace/review" }), action("查看完整报告", "route", { route: "/workspace/delivery" })] : []),
    ...(intent.selectedSkill === "remediation-implementation" ? [action("进入整改工作台", "route", { route: "/workspace/internalization" }), action("查看完整整改方案", "route", { route: "/workspace/delivery" })] : []),
    ...(intent.selectedSkill === "regulatory-decomposer" ? [action("查看完整条款", "route", { route: `/workspace/regulations/${ctx.regulation?.documentId || "REG-PBOC-2026-004"}` }), action("映射到内部制度", "send-prompt", { prompt: "当前外规影响哪些制度？" })] : [])
  ];
  const followUps = generateFollowUps({ ...providerAnswer, structuredContent }, { question: text, understanding, retrieval });
  return {
    activeSkill: intent.selectedSkill,
    content: validated.content,
    resultType: intent.selectedSkill,
    tool: skillToolDefinition(intent.selectedSkill),
    progress: [
      `已理解问题：${understanding.intent}`,
      `已检索 ${retrieval.clauses.length + retrieval.obligations.length + retrieval.mappings.length + retrieval.gaps.length} 条专业资料`,
      intent.agentBehavior === "answer" ? "读取已有结果生成回答" : `已将 ${skill?.displayName || intent.selectedSkill} 结构化结果提交给回答模型`
    ],
    citations: validated.citations,
    citationDetails: validated.citationDetails,
    actions,
    followUps,
    structuredContent,
    structuredResult: {
      ...structuredContent,
      behavior: intent.agentBehavior,
      contextType: session.contextType || moduleToContextType(session.activeModule),
      regulationId: ctx.regulation?.documentId,
      policyId: ctx.policy?.policyId,
      mappingIds: ctx.mappings.map((item) => item.mappingId),
      gapIds: ctx.gaps.map((item) => item.gapId)
    }
  };
}

function enabledSkillId(state, skillId) {
  const manifests = state.skillManifests || skillRegistry;
  const selected = manifests.find((skill) => skill.id === skillId);
  if (selected?.enabled !== false) return skillId;
  const fallback = manifests.find((skill) => skill.enabled !== false && skill.id !== skillId) || manifests.find((skill) => skill.enabled !== false);
  return fallback?.id || "regulatory-identification";
}

export async function sendAgentMessage(sessionId, body) {
  const text = String(body.content || body.message || "").trim();
  if (!text) throw new Error("Message content is required");
  const intent = routeIntent(text);
  let createdTask = null;
  await updateState((state) => {
    hydrateStateDefaults(state);
    const session = state.agentSessions.find((item) => item.sessionId === sessionId);
    if (!session) throw new Error("Agent session not found");
    const normalized = normalizeAgentContext(body.context || {});
    intent.selectedSkill = enabledSkillId(state, intent.selectedSkill);
    session.status = "running";
    session.activeModule = normalized.activeModule || session.activeModule;
    session.contextType = normalized.contextType || session.contextType;
    session.contextId = normalized.contextId || session.contextId;
    session.taskId = normalized.taskId || session.taskId;
    session.regulationId = normalized.regulationId || session.regulationId;
    session.policyIds = normalized.policyId ? [normalized.policyId] : normalized.policyIds || session.policyIds || [];
    session.clauseId = normalized.clauseId || session.clauseId;
    session.mappingId = normalized.mappingId || session.mappingId;
    session.gapId = normalized.gapId || session.gapId;
    state.agentMessages.push({
      messageId: nextId("MSG", state.agentMessages, "messageId"),
      sessionId,
      role: "user",
      content: text,
      context: body.context || {},
      createdAt: new Date().toISOString()
    });
    session.updatedAt = new Date().toISOString();
    return { session };
  });
  const sessionSnapshot = await updateState((state) => state.agentSessions.find((item) => item.sessionId === sessionId));
  if (!sessionSnapshot.taskId && body.executionMode === "execute" && intent.scenario === "regulatory-internalization" && intent.requiresConfirmation) {
    const created = await createTask(text);
    createdTask = created.task;
    await updateState((state) => {
      const session = state.agentSessions.find((item) => item.sessionId === sessionId);
      if (session) {
        session.taskId = created.task.taskId;
        session.activeSkill = intent.selectedSkill;
        session.updatedAt = new Date().toISOString();
      }
    });
  }
  return updateState(async (state) => {
    hydrateStateDefaults(state);
    const session = state.agentSessions.find((item) => item.sessionId === sessionId);
    if (!session) throw new Error("Agent session not found");
    const task = createdTask || activeTask(state, session.taskId) || activeTask(state);
    const reply = await buildAgentReply({ intent, session, task, state, text });
    const assistantMessage = {
      messageId: nextId("MSG", state.agentMessages, "messageId"),
      sessionId,
      role: "assistant",
      activeSkill: reply.activeSkill,
      content: reply.content,
      structuredContent: reply.structuredContent,
      progress: reply.progress,
      citations: reply.citations,
      citationDetails: reply.citationDetails,
      actions: reply.actions,
      followUps: reply.followUps,
      structuredResult: reply.structuredResult,
      tool: reply.tool,
      streamEvents: [
        { event: "message_started" },
        { event: "context_resolved", contextType: session.contextType || moduleToContextType(session.activeModule) },
        { event: "tool_started", toolId: reply.activeSkill },
        { event: "tool_progress", message: reply.progress?.[1] || "正在读取已有数据" },
        ...((reply.citations || []).map((evidenceId) => ({ event: "citation", evidenceId }))),
        { event: "content_delta", text: reply.content },
        ...((reply.actions || []).map((item) => ({ event: "action", action: item }))),
        { event: "message_completed" }
      ],
      resultType: reply.resultType,
      createdAt: new Date().toISOString()
    };
    state.agentMessages.push(assistantMessage);
    session.status = "active";
    session.activeSkill = intent.selectedSkill;
    session.toolCalls = [
      ...(session.toolCalls || []),
      {
        toolCallId: nextId("TOOL", session.toolCalls || [], "toolCallId"),
        messageId: assistantMessage.messageId,
        toolId: reply.activeSkill,
        behavior: intent.agentBehavior,
        status: "completed",
        createdAt: assistantMessage.createdAt
      }
    ];
    session.citations = reply.citations || [];
    session.actions = reply.actions || [];
    session.conversationSummary = summarizeConversation(session.conversationSummary, state.agentMessages.filter((message) => message.sessionId === sessionId));
    session.lastFocusItems = reply.structuredContent?.focusItems || [];
    session.lastReferencedEntities = reply.structuredContent?.referencedEntities || reply.structuredResult?.referencedEntities || {};
    session.updatedAt = assistantMessage.createdAt;
    addEvent(state, task?.taskId || state.activeTaskId, "running", `Agent 会话选择 ${getSkill(intent.selectedSkill)?.displayName || intent.selectedSkill}。`, "Agent Router");
    return { session, message: assistantMessage, intent, task };
  });
}

export async function listAgentMessages(sessionId) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const session = state.agentSessions.find((item) => item.sessionId === sessionId);
    if (!session) throw new Error("Agent session not found");
    return { sessionId, messages: state.agentMessages.filter((message) => message.sessionId === sessionId) };
  });
}

export async function getLLMProviderHealth() {
  const provider = createLLMProvider(llmConfig);
  const health = await provider.healthCheck();
  await updateState((state) => {
    hydrateStateDefaults(state);
    state.meta.llmHealth = health;
    return state.meta;
  });
  return { health };
}

export async function retryAgentMessage(messageId) {
  const snapshot = await updateState((state) => {
    hydrateStateDefaults(state);
    const message = state.agentMessages.find((item) => item.messageId === messageId);
    if (!message) throw new Error("Agent message not found");
    const sessionMessages = state.agentMessages.filter((item) => item.sessionId === message.sessionId);
    const index = sessionMessages.findIndex((item) => item.messageId === messageId);
    const previousUser = sessionMessages.slice(0, index + 1).reverse().find((item) => item.role === "user");
    if (!previousUser) throw new Error("No user message to retry");
    return { sessionId: message.sessionId, content: previousUser.content, context: previousUser.context || {} };
  });
  return sendAgentMessage(snapshot.sessionId, { content: snapshot.content, context: snapshot.context });
}

export async function getAgentSession(sessionId) {
  return updateState((state) => {
    hydrateStateDefaults(state);
    const session = state.agentSessions.find((item) => item.sessionId === sessionId);
    if (!session) throw new Error("Agent session not found");
    return {
      session,
      messages: state.agentMessages.filter((message) => message.sessionId === sessionId)
    };
  });
}

export async function stopAgentSession(sessionId) {
  return updateState((state) => {
    const session = state.agentSessions.find((item) => item.sessionId === sessionId);
    if (!session) throw new Error("Agent session not found");
    session.status = "stopped";
    session.updatedAt = new Date().toISOString();
    state.agentMessages.push({
      messageId: nextId("MSG", state.agentMessages, "messageId"),
      sessionId,
      role: "assistant",
      content: "已停止当前生成。可继续编辑问题后重新发送。",
      progress: ["用户已停止生成"],
      citations: [],
      createdAt: new Date().toISOString()
    });
    return { session };
  });
}

export async function submitReview(mappingId, decision, comment, actor = "合规复核员") {
  return updateState((state) => {
    const mapping = state.mappingLinks.find((item) => item.mappingId === mappingId);
    if (!mapping) throw new Error("Mapping not found");
    const before = mapping.decision;
    mapping.decision = decision;
    mapping.decisionReason = comment || (decision === "confirmed" ? "人工确认候选可作为 Gap 输入。" : "人工排除候选，不进入 Gap。");
    mapping.reviewedBy = actor;
    mapping.reviewedAt = new Date().toISOString();
    mapping.version += 1;
    state.reviewDecisions.unshift({
      reviewId: nextId("REV", state.reviewDecisions, "reviewId"),
      reviewType: "mapping",
      taskId: state.activeTaskId,
      mappingId,
      before,
      after: decision,
      decision,
      comment: mapping.decisionReason,
      reviewer: actor,
      reviewedAt: mapping.reviewedAt,
      createdAt: mapping.reviewedAt
    });
    state.reviewRecords = state.reviewDecisions;
    appendAudit(state, { entityType: "mapping", entityId: mappingId, action: "review_submitted", actor, before, after: decision, evidenceId: mapping.evidence[0]?.evidenceId });
    addEvent(state, state.activeTaskId, "approved", `复核完成：${mappingId} 已${decision === "confirmed" ? "确认" : "排除"}。`);
    const pending = state.mappingLinks.filter((item) => item.decision === "manual_review_required");
    const task = activeTask(state);
    const staleResult = markAffectedDownstreamStale(state, mappingId, `${mappingId} 已人工复核，相关 Gap 和整改需基于最新映射重新计算。`);
    if (task && pending.length === 0) {
      const mappingStep = task.steps.find((step) => step.skill === "regulatory-mapping");
      if (mappingStep) {
        mappingStep.status = "completed";
        mappingStep.progress = 100;
        mappingStep.completedAt = new Date().toISOString();
      }
      if (taskMode(task) === "draft") {
        for (const skillId of ["regulation-gap-analysis", "remediation-implementation"]) {
          const step = task.steps.find((item) => item.skill === skillId);
          if (step && step.status === "provisional") {
            step.status = "stale";
            step.blockingReason = "草稿结果基于未复核数据生成，复核完成后需重新运行。";
          }
        }
      } else {
        for (const skill of ["regulation-gap-analysis", "remediation-implementation"]) {
          const step = task.steps.find((item) => item.skill === skill);
          if (step) {
            step.status = "completed";
            step.progress = 100;
            step.completedAt = new Date().toISOString();
          }
        }
      }
      task.status = "running";
      task.blockingReason = "";
      task.pendingHumanActions = [];
      task.progress = Math.max(task.progress, 70);
      addEvent(state, task.taskId, taskMode(task) === "draft" ? "stale" : "running", taskMode(task) === "draft" ? "人工复核已完成，草稿 Gap 与整改已标记为过期。" : "人工复核已完成，自动恢复 Gap 分析与整改落地。");
      deriveTaskState(task);
      touchTask(task);
      if (task.status === "completed") addEvent(state, task.taskId, "completed", "Gap 分析和整改落地已基于复核结果完成。");
    } else if (task) {
      deriveTaskState(task);
      touchTask(task);
    }
    recomputeState(state);
    if (pending.length === 0 && task && taskMode(task) === "strict") {
      for (const gap of state.gapItems) {
        if (gap.status === "stale" || gap.provisional) {
          delete gap.status;
          delete gap.staleReason;
          gap.provisional = false;
        }
        if (gap.reviewStatus === "high_risk_review_required") {
          gap.reviewedBy = actor;
          gap.reviewedAt = new Date().toISOString();
        }
      }
      for (const action of state.remediationActions) {
        if (action.status === "stale" || action.provisional) {
          action.status = action.reviewStatus === "pending_approval" ? "待审批" : "草案";
          delete action.staleReason;
          action.provisional = false;
        }
      }
    }
    return { mapping, pendingReviews: pending.length, stale: staleResult };
  });
}

export async function bulkApproveReviews(actor = "合规复核员") {
  return updateState((state) => {
    const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
    for (const mapping of pending) {
      const before = mapping.decision;
      mapping.decision = mapping.scores.finalScore < 0.5 ? "excluded" : "confirmed";
      mapping.decisionReason =
        mapping.decision === "confirmed"
          ? "批量复核：确认候选可作为 Gap 输入，但保留风险提示。"
          : "批量复核：候选相关度不足，排除并作为无有效承接处理。";
      mapping.reviewedBy = actor;
      mapping.reviewedAt = new Date().toISOString();
      mapping.version += 1;
      state.reviewDecisions.unshift({
        reviewId: nextId("REV", state.reviewDecisions, "reviewId"),
        reviewType: "mapping",
        taskId: state.activeTaskId,
        mappingId: mapping.mappingId,
        before,
        after: mapping.decision,
        decision: mapping.decision,
        comment: mapping.decisionReason,
        reviewer: actor,
        reviewedAt: mapping.reviewedAt,
        createdAt: mapping.reviewedAt
      });
      appendAudit(state, { entityType: "mapping", entityId: mapping.mappingId, action: "bulk_review", actor, before, after: mapping.decision, evidenceId: mapping.evidence[0]?.evidenceId });
    }
    state.reviewRecords = state.reviewDecisions;
    const task = activeTask(state);
    if (task) {
      for (const step of task.steps) {
        if (["regulatory-mapping", "regulation-gap-analysis", "remediation-implementation"].includes(step.skill)) {
          step.status = "completed";
          step.progress = 100;
          step.completedAt = new Date().toISOString();
        }
      }
      deriveTaskState(task);
      task.blockingReason = "";
      task.pendingHumanActions = [];
      touchTask(task);
    }
    recomputeState(state);
    for (const gap of state.gapItems) {
      if (gap.reviewStatus === "high_risk_review_required") {
        gap.reviewedBy = actor;
        gap.reviewedAt = new Date().toISOString();
      }
    }
    addEvent(state, state.activeTaskId, "completed", `批量复核 ${pending.length} 条映射后，Gap 与整改结果已重新计算。`);
    return { approved: pending.length };
  });
}

export async function updateMapping(mappingId, patch) {
  return updateState((state) => {
    const mapping = state.mappingLinks.find((item) => item.mappingId === mappingId);
    if (!mapping) throw new Error("Mapping not found");
    const before = { decision: mapping.decision, internalClauseId: mapping.internalClauseId };
    if (patch.internalClauseId) mapping.internalClauseId = patch.internalClauseId;
    if (patch.decision) mapping.decision = patch.decision;
    mapping.decisionReason = patch.reason || mapping.decisionReason;
    mapping.reviewedBy = patch.actor || "Demo User";
    mapping.reviewedAt = new Date().toISOString();
    mapping.version += 1;
    recomputeState(state);
    const stale = markAffectedDownstreamStale(state, mappingId, `映射 ${mappingId} 已修改，下游 Gap 和整改需要重新计算。`);
    appendAudit(state, { entityType: "mapping", entityId: mappingId, action: "mapping_updated", actor: mapping.reviewedBy, before, after: { decision: mapping.decision, internalClauseId: mapping.internalClauseId }, evidenceId: mapping.evidence[0]?.evidenceId });
    addEvent(state, state.activeTaskId, "stale", `映射 ${mappingId} 已更新，相关 Gap 和整改已标记为过期。`);
    return { mapping, gapSummary: summarizeGaps(state.gapItems), stale };
  });
}

export async function recalculateGaps() {
  return updateState((state) => {
    for (const gap of state.gapItems || []) {
      delete gap.status;
      delete gap.staleReason;
      gap.provisional = false;
    }
    for (const action of state.remediationActions || []) {
      if (action.status === "stale") action.status = action.reviewStatus === "pending_approval" ? "待审批" : "草案";
      delete action.staleReason;
      action.provisional = false;
    }
    recomputeState(state);
    const task = activeTask(state);
    if (task) {
      task.version += 1;
      touchTask(task);
    }
    appendAudit(state, { entityType: "gap", entityId: "all", action: "recalculated", actor: "Demo User", before: null, after: `${state.gapItems.length} gap items` });
    addEvent(state, state.activeTaskId, "completed", "Gap 已按最新映射关系重新计算。");
    return { gapItems: state.gapItems, gapSummary: summarizeGaps(state.gapItems) };
  });
}

export async function uploadPolicyLibrary(taskId) {
  return updateState((state) => {
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    const before = task.status;
    task.status = "queued";
    task.blockingReason = "";
    task.pendingHumanActions = [];
    task.progress = 12;
    task.currentStep = task.steps.find((step) => step.status !== "completed")?.skill || "regulatory-identification";
    const check = task.plan.preflightChecks.find((item) => item.id === "PF-03");
    if (check) {
      check.status = "passed";
      check.detail = "已补充托管业务制度库，5 份制度、40 条条款可用于映射。";
    }
    touchTask(task);
    appendAudit(state, { taskId, entityType: "task", entityId: taskId, action: "input_uploaded", actor: "Demo User", before, after: task.status });
    addEvent(state, taskId, "queued", "内规制度库已补充，任务可从中断处继续。");
    return { task };
  });
}

export async function simulateStepFailure(taskId, stepId) {
  return updateState((state) => {
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    const step = task.steps.find((item) => item.stepId === stepId || item.skill === stepId);
    if (!step) throw new Error("Step not found");
    const before = step.status;
    step.status = "failed";
    step.error = "模拟工具调用失败：外部数据源 503，已保存错误并等待重试。";
    task.status = "failed";
    task.blockingReason = step.error;
    state.failures.unshift({
      failureId: nextId("FAIL", state.failures, "failureId"),
      taskId,
      stepId: step.stepId,
      message: step.error,
      createdAt: new Date().toISOString(),
      retried: false
    });
    appendAudit(state, { taskId, entityType: "workflowStep", entityId: step.stepId, action: "failed", actor: "Tool Adapter", before, after: "failed" });
    addEvent(state, taskId, "failed", step.error, "Tool Adapter");
    return { task, step };
  });
}

export async function retryStep(taskId, stepId) {
  return updateState((state) => {
    const task = activeTask(state, taskId);
    if (!task) throw new Error("Task not found");
    const step = task.steps.find((item) => item.stepId === stepId || item.skill === stepId);
    if (!step) throw new Error("Step not found");
    const before = step.status;
    step.status = "completed";
    step.progress = 100;
    step.error = undefined;
    task.status = state.mappingLinks.some((mapping) => mapping.decision === "manual_review_required") ? "review_required" : "running";
    task.blockingReason = task.status === "review_required" ? "仍有映射等待人工复核。" : "";
    deriveTaskState(task);
    const failure = state.failures.find((item) => item.taskId === taskId && item.stepId === step.stepId && !item.retried);
    if (failure) failure.retried = true;
    appendAudit(state, { taskId, entityType: "workflowStep", entityId: step.stepId, action: "retried", actor: "Demo User", before, after: step.status });
    addEvent(state, taskId, "completed", `${step.name} 已重试成功，任务状态已恢复。`);
    recomputeState(state);
    return { task, step };
  });
}

function artifactReadiness(state, task) {
  if (!task) {
    return { canGenerate: false, reportType: "formal", watermark: "", blockers: ["未找到任务"] };
  }
  const pendingMappings = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
  const highRiskUnreviewed = state.gapItems.filter((gap) => gap.reviewStatus === "high_risk_review_required" && !gap.reviewedAt);
  const mode = taskMode(task);
  if (mode === "draft") {
    return {
      canGenerate: true,
      reportType: "draft",
      watermark: "本报告基于尚未完成复核的数据生成，结论可能发生变化。",
      blockers: pendingMappings.map((mapping) => mapping.mappingId)
    };
  }
  const blockers = [];
  if (pendingMappings.length) blockers.push(`${pendingMappings.length} 条映射待复核`);
  if (highRiskUnreviewed.length) blockers.push(`${highRiskUnreviewed.length} 条高风险 Gap 待审核`);
  if (task.status !== "completed") blockers.push(`任务状态为 ${task.status}`);
  return {
    canGenerate: blockers.length === 0,
    reportType: "formal",
    watermark: "",
    blockers
  };
}

export async function generateArtifacts(taskId, options = {}) {
  return updateState((state) => {
    recomputeState(state);
    const task = activeTask(state, taskId) || activeTask(state);
    if (taskMode(task) === "draft" && options.reportType !== "draft") {
      const error = new Error("正式报告生成条件未满足：当前任务为草稿模式，只能生成草稿报告");
      error.statusCode = 400;
      throw error;
    }
    const readiness = options.reportType === "draft"
      ? {
          canGenerate: true,
          reportType: "draft",
          watermark: "本报告基于尚未完成复核的数据生成，结论可能发生变化。",
          blockers: []
        }
      : artifactReadiness(state, task);
    if (!readiness.canGenerate && options.reportType !== "draft") {
      const error = new Error(`正式报告生成条件未满足：${readiness.blockers.join("；")}`);
      error.statusCode = 400;
      throw error;
    }
    const scriptPath = join(ROOT_DIR, "scripts", "generate_artifacts.py");
    const result = spawnSync(pythonExecutable, [scriptPath, "--state", join(ROOT_DIR, "data", "state.json"), "--task-id", taskId || state.activeTaskId, "--outputs", OUTPUTS_DIR], {
      encoding: "utf-8"
    });
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || "Artifact generation failed");
    }
    const manifestLine = result.stdout.trim().split("\n").find((line) => line.startsWith("ARTIFACT_MANIFEST="));
    if (!manifestLine) throw new Error("Artifact generator did not return a manifest");
    const manifestPath = manifestLine.replace("ARTIFACT_MANIFEST=", "").trim();
    const artifacts = JSON.parse(result.stdout.trim().split("\n").find((line) => line.startsWith("ARTIFACTS_JSON="))?.replace("ARTIFACTS_JSON=", "") || "[]");
    const normalized = artifacts.map((artifact) => ({
      ...artifact,
      taskId: taskId || state.activeTaskId,
      reportType: readiness.reportType,
      watermark: readiness.watermark,
      relativePath: relative(OUTPUTS_DIR, artifact.absolutePath),
      url: `/api/artifacts?path=${encodeURIComponent(relative(OUTPUTS_DIR, artifact.absolutePath))}`
    }));
    state.artifacts = normalized;
    if (task) {
      task.artifacts = normalized;
      task.reportStatus = readiness.reportType === "draft" ? "draft_generated" : "formal_generated";
      task.version += 1;
      deriveTaskState(task);
      touchTask(task);
    }
    state.qualityChecks = runQualityChecks(state);
    appendAudit(state, { taskId: taskId || state.activeTaskId, entityType: "artifact", entityId: "delivery_package", action: "generated", actor: "Artifact Generator", before: null, after: manifestPath });
    addEvent(state, taskId || state.activeTaskId, "completed", `已生成 ${normalized.length} 个交付成果，全部来自同一任务版本。`, "Artifact Generator");
    return { artifacts: normalized, manifestPath };
  });
}
