const actionTypeNames = {
  policy: "制度",
  process: "流程",
  system: "系统",
  control: "控制点"
};

function priorityFromRisk(riskLevel, satisfaction) {
  if (riskLevel === "高" && satisfaction === "未满足") return "urgent";
  if (riskLevel === "高") return "high";
  if (riskLevel === "中") return "medium";
  return "low";
}

function targetDate(priority) {
  const dates = {
    urgent: "2026-08-15",
    high: "2026-10-31",
    medium: "2026-12-31",
    low: "2027-03-31"
  };
  return dates[priority];
}

function actionTypesForGap(gap) {
  if (gap.satisfaction === "满足") return [];
  if (gap.gapType.includes("控制点")) return ["system", "control"];
  if (gap.gapType.includes("时限")) return ["policy", "process"];
  if (gap.gapType.includes("适用范围")) return ["policy", "process", "control"];
  if (gap.gapType.includes("制度缺失")) return ["policy", "process", "control"];
  if (gap.gapType.includes("版本")) return ["policy"];
  return ["policy", "process"];
}

export function generateRemediationActions(gapItems, obligations = []) {
  const actions = [];
  for (const gap of gapItems) {
    const obligation = obligations.find((item) => item.obligationId === gap.obligationId);
    const types = actionTypesForGap(gap);
    for (const actionType of types) {
      const priority = priorityFromRisk(gap.riskLevel, gap.satisfaction);
      const actionId = `ACT-${String(actions.length + 1).padStart(3, "0")}`;
      actions.push({
        remediationId: actionId,
        actionId,
        gapId: gap.gapId,
        obligationId: gap.obligationId,
        mappingId: gap.mappingId,
        taskId: gap.taskId,
        actionType,
        dimension: actionTypeNames[actionType],
        changeType: gap.gapType.includes("缺失") ? "新增" : "修订",
        title: `${actionTypeNames[actionType]}整改：${gap.gapType}`,
        remediationTitle: `${actionTypeNames[actionType]}整改：${gap.gapType}`,
        description: `针对 ${obligation?.clauseNumber || gap.obligationId} 的${gap.gapType}，补齐${gap.missingElements.join("、")}。`,
        priority,
        status: priority === "urgent" || priority === "high" ? "待审批" : "草案",
        ownerDepartment: actionType === "system" ? "信息科技部" : actionType === "control" ? "运营管理部" : "托管业务部",
        responsibleDepartment: actionType === "system" ? "信息科技部" : actionType === "control" ? "运营管理部" : "托管业务部",
        supportingDepartments: ["合规管理部", "风险管理部"],
        collaboratingDepartments: ["合规管理部", "风险管理部"],
        startDate: "2026-07-15",
        targetDate: targetDate(priority),
        plannedCompletionDate: targetDate(priority),
        targetPolicyOrProcess:
          actionType === "policy"
            ? "托管业务管理办法"
            : actionType === "process"
              ? "托管业务操作规程"
              : actionType === "system"
                ? "托管业务监测系统"
                : "关键控制点矩阵",
        proposedRevision: `围绕${gap.gapType}补充${gap.missingElements.join("、")}，并建立条款级证据留存。`,
        targetPolicy: "托管业务管理办法",
        originalClause: "现行制度未完整覆盖或表述不明确。",
        proposedClause: `围绕${gap.gapType}补充${gap.missingElements.join("、")}，并建立条款级证据留存。`,
        processSteps: ["识别触发场景", "提交审批材料", "执行控制动作", "留存证据并复核"],
        systemImpact: actionType === "system" ? "需要补充监测规则、字段校验、提醒和日志留存。" : "无强制系统改造，需评估是否配置台账字段。",
        controlPointId: actionType === "control" ? `KCP-${actionId.slice(-3)}` : "",
        controlType: actionType === "control" ? (gap.gapType.includes("禁止") ? "preventive" : "detective") : "",
        dueDate: targetDate(priority),
        milestones: [
          "确认整改范围和责任分工",
          "形成制度/流程/系统修订方案",
          "完成复核、上线或发布",
          "收集验收证据并关闭问题"
        ],
        deliverables: [
          `${actionTypeNames[actionType]}修订说明`,
          "证据清单",
          "复核记录"
        ],
        acceptanceCriteria: [
          "整改内容可回溯至外规条款、Gap 和责任部门",
          "复核记录、审批记录和执行证据完整留存",
          "高风险事项经合规或法律部门确认"
        ],
        evidenceRequired: ["修订前后对照", "审批记录", "执行截图或抽样记录"],
        requiredEvidence: ["修订前后对照", "审批记录", "执行截图或抽样记录"],
        sourceEvidenceIds: (gap.sourceEvidence || []).map((item) => item.evidenceId).filter(Boolean),
        dependencies: ["制度映射复核完成", "高风险 Gap 审核完成"],
        implementationDifficulty: actionType === "system" ? "高" : actionType === "control" ? "中" : "中",
        policyDraft:
          actionType === "policy"
            ? {
                originalClause: "现行制度未完整覆盖或表述不明确。",
                revisedClause: `新增条款：托管业务应当依据${obligation?.clauseNumber || "对应外规条款"}落实${gap.missingElements.join("、")}，并形成可追溯证据。`,
                regulatoryBasis: [gap.obligationId],
                disclaimer: "本内容由 AI 辅助生成，须经法律合规部门审查后使用。"
              }
            : undefined,
        draftClause:
          actionType === "policy"
            ? `新增条款：托管业务应当依据${obligation?.clauseNumber || "对应外规条款"}落实${gap.missingElements.join("、")}，并形成可追溯证据。`
            : "",
        aiDisclaimer: actionType === "policy" ? "本内容由 AI 辅助生成，须经法律合规部门审查后使用。" : "",
        controlPoint:
          actionType === "control"
            ? {
                controlId: `KCP-${actionId.slice(-3)}`,
                controlType: gap.gapType.includes("禁止") ? "preventive" : "detective",
                evidenceRequired: ["审批记录", "系统日志", "抽样检查记录"]
              }
            : undefined,
        reviewStatus: priority === "urgent" || priority === "high" ? "pending_approval" : "draft"
      });
    }
  }
  return actions;
}
