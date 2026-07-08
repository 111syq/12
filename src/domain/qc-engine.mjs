export function runQualityChecks(state) {
  const checks = [
    {
      id: "QC-01",
      label: "外规文件存在原文",
      status: state.regulatoryDocuments.every((doc) => doc.sourceStatus === "official_text_available") ? "通过" : "未通过"
    },
    {
      id: "QC-02",
      label: "来源可追溯",
      status: state.evidence.length > 0 && state.evidence.every((item) => item.sourceUrl || item.sourceLocator) ? "通过" : "未通过"
    },
    {
      id: "QC-03",
      label: "监管义务均有 obligationId",
      status: state.regulatoryObligations.every((item) => item.obligationId && item.clauseNumber) ? "通过" : "未通过"
    },
    {
      id: "QC-04",
      label: "不存在孤立映射",
      status: state.mappingLinks.every((mapping) => state.regulatoryObligations.some((item) => item.obligationId === mapping.obligationId)) ? "通过" : "未通过"
    },
    {
      id: "QC-05",
      label: "低置信度映射复核",
      status: state.mappingLinks.some((mapping) => mapping.decision === "manual_review_required") ? "未通过" : "通过"
    },
    {
      id: "QC-06",
      label: "Gap 引用外规条款",
      status: state.gapItems.every((gap) => gap.obligationId) ? "通过" : "未通过"
    },
    {
      id: "QC-07",
      label: "Gap 引用内规或明确无匹配",
      status: state.gapItems.every((gap) => gap.internalClauseId || gap.satisfaction === "未满足" || gap.reviewStatus === "mapping_review_required") ? "通过" : "未通过"
    },
    {
      id: "QC-08",
      label: "满足度判断有理由",
      status: state.gapItems.every((gap) => gap.decisionReason) ? "通过" : "未通过"
    },
    {
      id: "QC-09",
      label: "风险评级有依据",
      status: state.gapItems.every((gap) => gap.riskBasis?.length) ? "通过" : "未通过"
    },
    {
      id: "QC-10",
      label: "整改建议回溯至 Gap",
      status: state.remediationActions.every((action) => state.gapItems.some((gap) => gap.gapId === action.gapId)) ? "通过" : "未通过"
    },
    {
      id: "QC-11",
      label: "制度草案引用监管依据",
      status: state.remediationActions.filter((action) => action.policyDraft).every((action) => action.policyDraft.regulatoryBasis.length) ? "通过" : "未通过"
    },
    {
      id: "QC-12",
      label: "高风险事项人工确认",
      status: state.gapItems.some((gap) => gap.reviewStatus === "high_risk_review_required") ? "有条件通过" : "通过"
    },
    {
      id: "QC-13",
      label: "交付物版本一致",
      status: state.artifacts.length === 0 ? "有条件通过" : state.artifacts.every((artifact) => artifact.taskId === state.activeTaskId) ? "通过" : "未通过"
    },
    {
      id: "QC-14",
      label: "报告数据与页面 KPI 一致",
      status: state.gapItems.length === state.regulatoryObligations.length ? "通过" : "未通过"
    },
    {
      id: "QC-15",
      label: "任务状态不伪造完成",
      status: state.tasks.every((task) => task.status !== "completed" || state.artifacts.length > 0) ? "通过" : "未通过"
    }
  ];
  const hasFail = checks.some((check) => check.status === "未通过");
  const hasConditional = checks.some((check) => check.status === "有条件通过");
  return {
    status: hasFail ? "未通过" : hasConditional ? "有条件通过" : "通过",
    checks
  };
}
