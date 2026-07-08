import test from "node:test";
import assert from "node:assert/strict";
import { routeIntent } from "../src/agent-core/intent-router.mjs";
import { buildPlan } from "../src/agent-core/planner.mjs";
import { calculateGaps } from "../src/domain/gap-engine.mjs";
import { makeSeedState } from "../src/domain/seed.mjs";
import { coreHomeModules, extensionHomeModules } from "../src/domain/home-modules.mjs";
import { skillOrder } from "../src/domain/config.mjs";

test("intent router identifies full regulatory internalization", () => {
  const intent = routeIntent("请分析人民银行令〔2026〕第4号，完成制度映射、Gap分析和整改建议");
  assert.equal(intent.scenario, "regulatory-internalization");
  assert.equal(intent.executionMode, "full-five-step");
  assert.ok(intent.requestedOutputs.includes("mapping_matrix.xlsx"));
  assert.ok(intent.requestedOutputs.includes("gap_analysis.html"));
  assert.ok(intent.needsHumanReview);
});

test("planner keeps mapping before gap analysis", () => {
  const intent = routeIntent("执行完整外规内化");
  const plan = buildPlan(intent, "TASK-TEST");
  const skillIds = plan.steps.map((step) => step.skill);
  assert.ok(skillIds.indexOf("regulatory-mapping") < skillIds.indexOf("regulation-gap-analysis"));
  assert.equal(plan.steps.find((step) => step.skill === "regulatory-mapping").humanGate, "low-confidence-mapping-review");
});

test("gap engine keeps satisfaction enum normalized", () => {
  const state = makeSeedState();
  const mapping = state.mappingLinks.find((item) => item.obligationId === "OBL-006");
  mapping.decision = "manual_review_required";
  const gaps = calculateGaps(state);
  const gap = gaps.find((item) => item.obligationId === "OBL-006");
  assert.ok(["满足", "部分满足", "未满足"].includes(gap.satisfaction));
  assert.equal(gap.reviewStatus, "mapping_review_required");
});

test("skill manifests expose required operating rules", () => {
  const state = makeSeedState();
  const mappingSkill = state.skillManifests.find((skill) => skill.id === "regulatory-mapping");
  assert.equal(mappingSkill.displayName, "制度映射");
  assert.equal(mappingSkill.enabled, true);
  assert.equal(mappingSkill.locked, true);
  assert.ok(mappingSkill.triggers.includes("制度映射"));
  assert.ok(mappingSkill.acceptedInputs);
  assert.ok(mappingSkill.outputSchema.includes("mapping_matrix.xlsx"));
  assert.ok(mappingSkill.standard_operating_procedure.length >= 5);
  assert.ok(mappingSkill.quality_control_rules.some((rule) => rule.includes("低置信度")));
});

test("home modules keep first three fixed and extensions configurable", () => {
  assert.deepEqual(coreHomeModules.map((module) => module.route), [
    "/workspace/regulations",
    "/workspace/policies",
    "/workspace/internalization"
  ]);
  assert.equal(extensionHomeModules.length, 3);
  assert.equal(extensionHomeModules.find((module) => module.id === "more-capabilities").route, "/settings/modules");
  assert.ok(extensionHomeModules.every((module) => "sortOrder" in module && "enabled" in module && "accentType" in module));
});

test("skill order is the required five-step sequence", () => {
  assert.deepEqual(skillOrder, [
    "regulatory-identification",
    "regulatory-decomposer",
    "regulatory-mapping",
    "regulation-gap-analysis",
    "remediation-implementation"
  ]);
});

test("intent router selects expected skills", () => {
  assert.equal(routeIntent("扫描最近新规").selectedSkill, "regulatory-identification");
  assert.equal(routeIntent("解读这份文件").selectedSkill, "regulatory-decomposer");
  assert.equal(routeIntent("匹配内部制度").selectedSkill, "regulatory-mapping");
  assert.equal(routeIntent("做 Gap 分析").selectedSkill, "regulation-gap-analysis");
  assert.equal(routeIntent("生成整改方案").selectedSkill, "remediation-implementation");
});

test("intent router returns orchestration sequence instead of always running five steps", () => {
  assert.deepEqual(routeIntent("扫描最近七天新规").skillSequence, ["regulatory-identification"]);
  assert.deepEqual(routeIntent("解释当前文件第八条").skillSequence, ["regulatory-decomposer"]);
  assert.equal(routeIntent("解释当前文件第八条").executionScope, "clause-level");
  assert.deepEqual(routeIntent("映射当前外规到内部制度").skillSequence, ["regulatory-mapping"]);
  assert.deepEqual(routeIntent("这项制度是否满足监管要求").skillSequence, ["regulatory-mapping", "regulation-gap-analysis"]);
  assert.deepEqual(routeIntent("生成整改方案").skillSequence, ["regulation-gap-analysis", "remediation-implementation"]);
  assert.deepEqual(routeIntent("查询之前的分析结果").skillSequence, []);
  assert.equal(routeIntent("查询之前的分析结果").executionMode, "read-existing");
});

test("intent router separates answer, analyze and execute behavior", () => {
  assert.equal(routeIntent("解释当前文件第八条").agentBehavior, "answer");
  assert.equal(routeIntent("这个制度是否覆盖当前外规？").agentBehavior, "analyze");
  assert.equal(routeIntent("帮我生成整改建议").agentBehavior, "analyze");
  assert.equal(routeIntent("扫描最近七天新规").agentBehavior, "execute");
  assert.equal(routeIntent("扫描最近七天新规").requiresConfirmation, true);
});
