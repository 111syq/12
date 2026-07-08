const highRiskObligations = new Set(["OBL-003", "OBL-005", "OBL-006", "OBL-007", "OBL-014", "OBL-015", "OBL-019"]);

const gapTypeByTheme = {
  "风险准备金": "制度缺失",
  "关联交易": "适用范围不足",
  "数据安全": "证据留存缺失",
  "负面清单": "制度覆盖不完整",
  "系统控制": "控制点缺失",
  "信息披露": "时限要求缺失",
  "外包管理": "执行证据不足",
  "客户权益": "责任主体缺失"
};

function getClause(clauses, internalClauseId) {
  return clauses.find((clause) => clause.internalClauseId === internalClauseId);
}

function getPrimaryMapping(mappings, obligationId) {
  return mappings
    .filter((mapping) => mapping.obligationId === obligationId)
    .sort((a, b) => b.version - a.version || b.scores.finalScore - a.scores.finalScore)[0];
}

function satisfactionFromMapping(mapping, clause) {
  if (!mapping) {
    return {
      satisfaction: "未满足",
      reason: "未形成可确认的候选映射，需要补充内规资料或人工判断无匹配原因。"
    };
  }
  if (mapping.decision === "manual_review_required") {
    return {
      satisfaction: "部分满足",
      reason: "低置信度映射尚未人工复核，不能直接生成最终 Gap 结论。"
    };
  }
  if (mapping.decision === "excluded") {
    return {
      satisfaction: "未满足",
      reason: mapping.decisionReason || "人工排除候选映射后未发现有效内规承接。"
    };
  }
  if (mapping.decision !== "confirmed" && mapping.decision !== "candidate") {
    return {
      satisfaction: "部分满足",
      reason: "映射决策状态不支持 Gap 判断。"
    };
  }
  if (!clause) {
    return {
      satisfaction: "部分满足",
      reason: "映射关系缺少内规条款对象，可能是制度库不完整。"
    };
  }
  if (mapping.scores.finalScore >= 0.88 && !clause.expired) {
    return {
      satisfaction: "满足",
      reason: "外规要求与现行内规条款在监管要求、操作要求和检查重点上高度一致。"
    };
  }
  if (mapping.scores.finalScore >= 0.68) {
    return {
      satisfaction: "部分满足",
      reason: clause.expired
        ? "候选条款相关但制度版本滞后，需要修订后才能完整承接。"
        : "内规已有承接基础，但在时限、证据、适用范围或控制点上仍需补充。"
    };
  }
  return {
    satisfaction: "未满足",
    reason: "现有候选条款仅有弱相关性，不能证明已形成制度承接。"
  };
}

function inferRisk(obligation, satisfaction) {
  if (satisfaction === "满足") return "低";
  if (highRiskObligations.has(obligation.obligationId)) return "高";
  if (obligation.obligationType === "prohibited" || obligation.obligationType === "restricted") return "高";
  return "中";
}

function inferGapType(obligation, satisfaction, clause) {
  if (satisfaction === "满足") return "无 Gap";
  const theme = obligation.object || "";
  const key = Object.keys(gapTypeByTheme).find((candidate) => theme.includes(candidate));
  if (key) return gapTypeByTheme[key];
  if (!clause) return "制度缺失";
  if (clause.expired) return "内规版本滞后";
  return satisfaction === "部分满足" ? "制度覆盖不完整" : "操作步骤缺失";
}

function missingElements(satisfaction, gapType) {
  if (satisfaction === "满足") return [];
  const common = ["证据留存", "责任主体"];
  if (gapType.includes("时限")) return ["监管时限", ...common];
  if (gapType.includes("控制点")) return ["监测规则", "系统留痕", ...common];
  if (gapType.includes("适用范围")) return ["关联方穿透范围", "利益冲突评估", ...common];
  if (gapType.includes("制度缺失")) return ["制度条款", "审批流程", ...common];
  return ["操作步骤", ...common];
}

export function calculateGaps({ regulatoryObligations, internalPolicyClauses, mappingLinks }) {
  return regulatoryObligations.map((obligation, index) => {
    const mapping = getPrimaryMapping(mappingLinks, obligation.obligationId);
    const clause = mapping ? getClause(internalPolicyClauses, mapping.internalClauseId) : undefined;
    const { satisfaction, reason } = satisfactionFromMapping(mapping, clause);
    const riskLevel = inferRisk(obligation, satisfaction);
    const gapType = inferGapType(obligation, satisfaction, clause);
    const missing = missingElements(satisfaction, gapType);
    return {
      gapId: `GAP-${String(index + 1).padStart(3, "0")}`,
      taskId: "TASK-2026-0001",
      obligationId: obligation.obligationId,
      mappingId: mapping?.mappingId,
      internalClauseId: clause?.internalClauseId,
      satisfaction,
      gapType,
      riskLevel,
      businessArea: obligation.object?.split("和")[0] || "托管业务",
      heatmapBucket: `${riskLevel}-${gapType}`,
      decisionReason: reason,
      missingElements: missing,
      riskBasis: obligation.riskBasis,
      remediationSuggestion:
        satisfaction === "满足"
          ? "维持现有制度并纳入持续监测。"
          : `围绕${gapType}补充制度、流程、系统和控制点，并保留条款级证据。`,
      evidenceCompleteness:
        satisfaction === "满足" ? 0.95 : satisfaction === "部分满足" ? 0.72 : 0.48,
      sourceEvidence: [
        ...(obligation.sourceEvidence || []),
        ...(mapping?.evidence || []),
        ...(clause
          ? [
              {
                evidenceId: `EV-CLAUSE-${clause.internalClauseId}`,
                sourceType: "database",
                sourceName: clause.policyTitle,
                sourceLocator: clause.clauseNumber,
                capturedAt: "2026-07-07T10:16:00+08:00",
                excerpt: clause.clauseText
              }
            ]
          : [])
      ],
      reviewStatus:
        mapping?.decision === "manual_review_required"
          ? "mapping_review_required"
          : riskLevel === "高" && satisfaction !== "满足"
            ? "high_risk_review_required"
            : "system_generated",
      version: mapping?.version || 1,
      generatedAt: new Date().toISOString()
    };
  });
}

export function summarizeGaps(gapItems) {
  const summary = {
    total: gapItems.length,
    coverageRate: 0,
    bySatisfaction: {},
    byRisk: {},
    highRiskCount: 0,
    insufficientCount: 0,
    evidenceScore: 0
  };
  let covered = 0;
  let evidence = 0;
  for (const gap of gapItems) {
    summary.bySatisfaction[gap.satisfaction] = (summary.bySatisfaction[gap.satisfaction] || 0) + 1;
    summary.byRisk[gap.riskLevel] = (summary.byRisk[gap.riskLevel] || 0) + 1;
    if (gap.satisfaction === "满足" || gap.satisfaction === "部分满足") covered += 1;
    if (gap.riskLevel === "高") summary.highRiskCount += 1;
    if (gap.reviewStatus === "mapping_review_required") summary.insufficientCount += 1;
    evidence += gap.evidenceCompleteness;
  }
  summary.coverageRate = summary.total ? Number((covered / summary.total).toFixed(2)) : 0;
  summary.evidenceScore = summary.total ? Number((evidence / summary.total).toFixed(2)) : 0;
  return summary;
}
