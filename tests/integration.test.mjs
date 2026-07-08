import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  createAgentSession,
  createTask,
  generateArtifacts,
  getEvidence,
  getAgentSession,
  recalculateGaps,
  retryStep,
  runTask,
  runTaskStep,
  sendAgentMessage,
  simulateStepFailure,
  submitReview,
  updateMapping,
  updateSkillDefinition,
  uploadPolicy,
  uploadPolicyLibrary,
  uploadRegulation
} from "../src/agent-core/orchestrator.mjs";
import { resetState, readState } from "../src/domain/state-store.mjs";

test("complete regulatory internalization pauses for review, then finishes after reviews", async () => {
  await resetState();
  const created = await createTask("请分析人民银行令〔2026〕第4号，结合现有托管业务制度库完成外规内化，并生成映射矩阵、Gap报告和整改建议。");
  await runTask(created.task.taskId);
  let state = await readState();
  let task = state.tasks.find((item) => item.taskId === created.task.taskId);
  assert.equal(task.status, "review_required");
  assert.equal(task.steps.find((step) => step.skill === "regulatory-mapping").status, "review_required");
  assert.ok(task.steps.filter((step) => ["regulation-gap-analysis", "remediation-implementation"].includes(step.skill)).every((step) => step.status === "blocked"));
  const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
  assert.ok(pending.length >= 2);

  for (const mapping of pending) {
    await submitReview(mapping.mappingId, mapping.scores.finalScore < 0.5 ? "excluded" : "confirmed", "集成测试复核");
  }
  state = await readState();
  task = state.tasks.find((item) => item.taskId === created.task.taskId);
  assert.equal(task.status, "completed");
  assert.equal(state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required").length, 0);
  assert.ok(state.gapItems.length >= 20);
  assert.ok(state.remediationActions.length >= 8);
});

test("mapping changes recalculate gap and update audit trail", async () => {
  await resetState();
  const before = await readState();
  const auditBefore = before.auditLogs.length;
  await submitReview("MAP-006", "confirmed", "确认关联方制度候选");
  const result = await recalculateGaps();
  const state = await readState();
  assert.ok(result.gapSummary.total >= 20);
  assert.ok(state.auditLogs.length > auditBefore);
});

test("missing input scenario can resume from blocked input check", async () => {
  await resetState();
  const created = await createTask("不提供内规，只创建一个资料缺失场景");
  assert.equal(created.task.status, "blocked");
  await uploadPolicyLibrary(created.task.taskId);
  await runTask(created.task.taskId);
  const state = await readState();
  const task = state.tasks.find((item) => item.taskId === created.task.taskId);
  assert.notEqual(task.status, "blocked");
});

test("tool failure is saved and retry resumes the workflow", async () => {
  await resetState();
  const taskId = (await readState()).activeTaskId;
  await simulateStepFailure(taskId, "regulatory-mapping");
  let state = await readState();
  assert.equal(state.tasks.find((task) => task.taskId === taskId).status, "failed");
  assert.ok(state.failures.length > 0);
  await retryStep(taskId, "regulatory-mapping");
  state = await readState();
  assert.notEqual(state.tasks.find((task) => task.taskId === taskId).status, "failed");
  assert.equal(state.failures[0].retried, true);
});

test("artifact generation writes real deliverables", async () => {
  await resetState();
  const state = await readState();
  const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
  for (const mapping of pending) {
    await submitReview(mapping.mappingId, "confirmed", "生成交付前复核");
  }
  const result = await generateArtifacts(state.activeTaskId);
  const names = result.artifacts.map((artifact) => artifact.fileName);
  assert.ok(names.includes("mapping_matrix.xlsx"));
  assert.ok(names.includes("gap_analysis.html"));
  assert.ok(names.includes("remediation_plan.docx"));
  assert.ok(names.includes("delivery_bundle.zip"));
  for (const artifact of result.artifacts) {
    assert.ok(existsSync(artifact.absolutePath));
  }
});

test("agent session preserves regulation context and selects skill", async () => {
  await resetState();
  const created = await createAgentSession({
    activeModule: "regulations",
    regulationId: "REG-PBOC-2026-004",
    clauseId: "REG-PBOC-2026-004-06"
  });
  const result = await sendAgentMessage(created.session.sessionId, {
    content: "这份外规的第八条适用于哪些机构？",
    context: {
      activeModule: "regulations",
      regulationId: "REG-PBOC-2026-004",
      clauseId: "REG-PBOC-2026-004-06"
    }
  });
  assert.equal(result.intent.selectedSkill, "regulatory-decomposer");
  assert.equal(result.intent.agentBehavior, "answer");
  assert.ok(result.message.content.includes("第八条"));
  assert.ok(result.message.citations.length >= 1);
  const session = await getAgentSession(created.session.sessionId);
  assert.equal(session.session.regulationId, "REG-PBOC-2026-004");
  assert.equal(session.session.clauseId, "REG-PBOC-2026-004-06");
  assert.ok(session.messages.some((message) => message.role === "assistant"));
});

test("agent answers in current session without creating task or forcing navigation", async () => {
  await resetState();
  const before = await readState();
  const taskCountBefore = before.tasks.length;
  const created = await createAgentSession({ activeModule: "home", contextType: "home" });
  const result = await sendAgentMessage(created.session.sessionId, {
    content: "这个制度是否覆盖当前外规？",
    context: { activeModule: "home", contextType: "home", regulationId: "REG-PBOC-2026-004", policyId: "POL-001" }
  });
  const after = await readState();
  assert.equal(after.tasks.length, taskCountBefore);
  assert.equal(result.intent.agentBehavior, "analyze");
  assert.ok(result.message.content.includes("映射") || result.message.content.includes("Gap"));
  assert.ok(result.message.citations.length >= 1);
  assert.ok(result.message.actions.every((item) => item.kind !== "auto-route"));
});

test("execute-like agent request returns confirmation actions before running task", async () => {
  await resetState();
  const before = await readState();
  const created = await createAgentSession({ activeModule: "home", contextType: "home" });
  const result = await sendAgentMessage(created.session.sessionId, {
    content: "扫描最近七天新规",
    context: { activeModule: "home", contextType: "home" }
  });
  const after = await readState();
  assert.equal(after.tasks.length, before.tasks.length);
  assert.equal(result.intent.agentBehavior, "execute");
  assert.equal(result.message.resultType, "confirmation_request");
  assert.ok(result.message.actions.some((item) => item.kind === "create-task" && item.label === "确认执行"));
});

test("agent supports multi-turn regulatory follow-up with references", async () => {
  await resetState();
  const created = await createAgentSession({ activeModule: "home", contextType: "home" });
  const context = { activeModule: "home", contextType: "home" };
  const first = await sendAgentMessage(created.session.sessionId, { content: "分析当前外规。", context });
  const second = await sendAgentMessage(created.session.sessionId, { content: "其中第二点影响哪些制度？", context });
  const third = await sendAgentMessage(created.session.sessionId, { content: "风险最高的是哪个？", context });
  const fourth = await sendAgentMessage(created.session.sessionId, { content: "针对它生成整改建议。", context });
  const session = await getAgentSession(created.session.sessionId);

  assert.equal(session.messages.filter((message) => message.role === "user").length, 4);
  assert.ok(first.message.content.includes("结论"));
  assert.ok(first.message.content.includes("数据") || first.message.content.includes("平台当前已导入"));
  assert.ok(first.message.structuredContent.focusItems.length >= 3);
  assert.equal(second.message.structuredContent.queryUnderstanding.resolvedReferences[0].title, "关联交易");
  assert.ok(second.message.content.includes("制度映射") || second.message.content.includes("候选制度"));
  assert.equal(third.message.structuredContent.focusItems[0].type, "gap");
  assert.equal(fourth.message.structuredContent.queryUnderstanding.resolvedReferences[0].id, third.message.structuredContent.focusItems[0].gapId);
  assert.ok(fourth.message.content.includes("制度、流程、系统和控制点"));
  assert.ok(fourth.message.citationDetails.length >= 1);
});

test("demo provider creates deep answer and does not claim realtime scan", async () => {
  await resetState();
  const created = await createAgentSession({ activeModule: "home", contextType: "home" });
  const result = await sendAgentMessage(created.session.sessionId, {
    content: "给我分析最新的外规。",
    context: { activeModule: "home", contextType: "home" }
  });
  assert.ok(result.message.content.includes("结论"));
  assert.ok(result.message.content.includes("主要影响"));
  assert.ok(result.message.content.includes("对内部制度的影响"));
  assert.ok(result.message.content.includes("数据") || result.message.content.includes("已收录"));
  assert.ok(result.message.citationDetails.some((item) => item.label.includes("人民银行令")));
  assert.ok(result.message.followUps.length >= 2);
  assert.equal(result.message.structuredContent.providerMode, "demo");
  assert.ok(!result.message.content.includes("全市场全部最新"));
});

test("uploads validate files and append searchable records", async () => {
  await resetState();
  const regulation = await uploadRegulation({
    fileName: "监管通知.md",
    size: 128,
    mimeType: "text/markdown",
    content: "第一条 金融机构应当保存检查证据。"
  });
  const policy = await uploadPolicy({
    fileName: "内部制度.md",
    size: 128,
    mimeType: "text/markdown",
    content: "第一条 本制度要求保存检查证据。"
  });
  const state = await readState();
  assert.ok(state.regulatoryDocuments.some((item) => item.documentId === regulation.regulation.documentId));
  assert.ok(state.internalPolicies.some((item) => item.policyId === policy.policy.policyId));
});

test("single step run and skill toggle update persisted state", async () => {
  await resetState();
  const taskId = (await readState()).activeTaskId;
  await runTaskStep(taskId, "regulatory-identification");
  await updateSkillDefinition("regulatory-mapping", { enabled: false });
  const state = await readState();
  assert.equal(state.tasks.find((task) => task.taskId === taskId).steps.find((step) => step.skill === "regulatory-identification").status, "completed");
  assert.equal(state.skillManifests.find((skill) => skill.id === "regulatory-mapping").enabled, false);
});

test("agent router skips disabled skill definitions", async () => {
  await resetState();
  await updateSkillDefinition("regulatory-mapping", { enabled: false });
  const created = await createAgentSession({ activeModule: "internalization" });
  const result = await sendAgentMessage(created.session.sessionId, {
    content: "请执行制度映射",
    context: { activeModule: "internalization" }
  });
  assert.notEqual(result.intent.selectedSkill, "regulatory-mapping");
});

test("draft mode keeps downstream provisional and blocks formal report", async () => {
  await resetState();
  const created = await createTask("草稿模式完成该新规的全面内化", { runMode: "draft" });
  await runTask(created.task.taskId);
  const state = await readState();
  const task = state.tasks.find((item) => item.taskId === created.task.taskId);
  assert.equal(task.runMode, "draft");
  assert.equal(task.status, "provisional");
  assert.equal(task.steps.find((step) => step.skill === "regulation-gap-analysis").status, "provisional");
  assert.equal(task.steps.find((step) => step.skill === "remediation-implementation").status, "provisional");
  await assert.rejects(() => generateArtifacts(task.taskId), /正式报告生成条件未满足/);
  const draft = await generateArtifacts(task.taskId, { reportType: "draft" });
  assert.ok(draft.artifacts.every((artifact) => artifact.reportType === "draft"));
});

test("mapping update marks only affected downstream results stale", async () => {
  await resetState();
  const stateBefore = await readState();
  const affectedBefore = stateBefore.gapItems.find((gap) => gap.mappingId === "MAP-015");
  const unaffectedBefore = stateBefore.gapItems.find((gap) => gap.mappingId && gap.mappingId !== "MAP-015");
  await updateMapping("MAP-015", { reason: "测试修改 MAP-015" });
  const state = await readState();
  const affectedAfter = state.gapItems.find((gap) => gap.gapId === affectedBefore.gapId);
  const unaffectedAfter = state.gapItems.find((gap) => gap.gapId === unaffectedBefore.gapId);
  assert.equal(affectedAfter.status, "stale");
  assert.notEqual(unaffectedAfter.status, "stale");
});

test("evidence chain can trace from remediation to source evidence", async () => {
  await resetState();
  const state = await readState();
  const action = state.remediationActions.find((item) => item.sourceEvidenceIds?.length);
  assert.ok(action);
  const evidenceId = action.sourceEvidenceIds[0];
  const result = await getEvidence(evidenceId);
  assert.equal(result.evidence.evidenceId, evidenceId);
  assert.ok(result.usedBy.some((item) => item.entityType));
});
