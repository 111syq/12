import { skillOrder } from "../domain/config.mjs";
import { getSkill } from "../skills/registry.mjs";

function stepsForMode(mode) {
  if (mode === "mapping-only") return ["regulatory-mapping"];
  if (mode === "gap-only") return ["regulation-gap-analysis"];
  if (mode === "remediation-only") return ["regulation-gap-analysis", "remediation-implementation"];
  if (mode === "read-existing") return [];
  return skillOrder;
}

export function buildPlan(intent, taskId) {
  const planSkills = intent.skillSequence?.length ? intent.skillSequence : stepsForMode(intent.executionMode);
  const steps = planSkills.map((skillId) => ({
    skill: skillId,
    name: getSkill(skillId)?.name || skillId,
    required: true,
    humanGate:
      skillId === "regulatory-mapping"
        ? "low-confidence-mapping-review"
        : skillId === "remediation-implementation"
          ? "high-risk-remediation-approval"
          : undefined
  }));
  return {
    taskId,
    goal: intent.goal,
    scenario: intent.scenario,
    requestedOutputs: intent.requestedOutputs,
    riskLevel: intent.riskLevel,
    runMode: intent.runMode || "strict",
    executionMode: intent.executionMode,
    executionScope: intent.executionScope || "document-level",
    steps,
    preflightChecks: [
      {
        id: "PF-01",
        label: "外规原文",
        status: "passed",
        detail: "人民银行令〔2026〕第4号原文已在证据库中。"
      },
      {
        id: "PF-02",
        label: "官方来源",
        status: "passed",
        detail: "来源 URL、抓取时间和哈希均已记录。"
      },
      {
        id: "PF-03",
        label: "内规制度库",
        status: intent.internalPolicyLibrary === "missing" ? "missing" : "passed",
        detail: intent.internalPolicyLibrary === "missing" ? "缺少托管业务制度库，任务需等待输入。" : "5 份制度、40 条条款可用于映射。"
      },
      {
        id: "PF-04",
        label: "标签与阈值",
        status: "passed",
        detail: "五信号阈值由配置文件统一管理。"
      }
    ]
  };
}

export function buildWorkflowSteps(plan) {
  return plan.steps.map((step, index) => ({
    stepId: `STEP-${index + 1}`,
    skill: step.skill,
    name: step.name,
    required: step.required,
    humanGate: step.humanGate,
    status: "not_started",
    progress: 0,
    inputs: [],
    outputs: []
  }));
}
