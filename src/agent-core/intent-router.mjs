export function routeIntent(command) {
  const text = (command || "").trim();
  const selectedSkill = selectSkill(text);
  const skillSequence = selectSkillSequence(text, selectedSkill);
  const agentBehavior = selectAgentBehavior(text, skillSequence);
  const mappingOnly = /只.*(制度映射|映射)|mapping only|只做映射/i.test(text);
  const gapOnly = /只.*(Gap|差距)|gap only|只做Gap/i.test(text);
  const remediationOnly = /生成.*(整改|修订)|起草.*制度|整改方案|系统改造|控制点/i.test(text);
  const readOnly = /查询|查看已有|之前的分析|已有 Gap|已有Gap|历史结果|不要重新执行/i.test(text);
  const missingPolicy = /无内规|不提供内规|没有内规|缺少内规/i.test(text);
  const runMode = /草稿|快速预览|demo|临时/i.test(text) ? "draft" : "strict";
  const requestedOutputs = [];
  if (/Excel|制度映射|映射矩阵|mapping/i.test(text)) requestedOutputs.push("mapping_matrix.xlsx");
  if (/Gap|差距|报告|html/i.test(text)) requestedOutputs.push("gap_analysis.html");
  if (/整改|落地|建议|docx/i.test(text)) requestedOutputs.push("remediation_plan.docx");
  if (/交付包|zip|打包/i.test(text)) requestedOutputs.push("delivery_bundle.zip");

  return {
    originalCommand: text,
    goal: text || "执行外规内化专业任务",
    scenario: /尽调|due diligence/i.test(text)
      ? "due-diligence"
      : /风险监测|monitor/i.test(text)
        ? "risk-monitoring"
        : "regulatory-internalization",
    businessDomain: /托管/.test(text) ? "托管业务" : "专业服务",
    targetDocument: /人民银行令|PBOC|第 ?4 ?号/i.test(text) ? "REG-PBOC-2026-004" : "REG-PBOC-2026-004",
    internalPolicyLibrary: missingPolicy ? "missing" : "托管业务制度库",
    requestedOutputs: requestedOutputs.length
      ? requestedOutputs
      : mappingOnly
        ? ["mapping_matrix.xlsx", "mapping_matrix.json"]
        : gapOnly
          ? ["gap_analysis.html", "gap_items.json"]
          : ["mapping_matrix.xlsx", "gap_analysis.html", "remediation_plan.docx", "delivery_bundle.zip"],
    riskLevel: /高风险|禁止|处罚|客户权益|资金|数据/.test(text) ? "high" : "medium",
    selectedSkill,
    skillSequence: readOnly ? [] : skillSequence,
    executionMode: readOnly
      ? "read-existing"
      : mappingOnly
        ? "mapping-only"
        : gapOnly
          ? "gap-only"
          : remediationOnly
            ? "remediation-only"
            : skillSequence.length === 1
              ? "single-skill"
              : skillSequence.length === 2
                ? "combined"
                : "full-five-step",
    runMode,
    executionScope: /第.+条|当前条款|clause/i.test(text) ? "clause-level" : "document-level",
    agentBehavior,
    requiresConfirmation: agentBehavior === "execute",
    shouldExecuteSkill: !readOnly && agentBehavior !== "answer",
    needsHumanReview: true,
    constraints: missingPolicy ? ["internal_policy_missing"] : []
  };
}

function selectSkill(text) {
  if (/扫描|新规|识别|导入|上传外规|regulatory identification/i.test(text)) return "regulatory-identification";
  if (/解读|拆解|条款|第.+条|适用于|监管要求|监管意图|decomposition|decomposer/i.test(text)) return "regulatory-decomposer";
  if (/整改|落地|修订|制度条款起草|整改方案|remediation/i.test(text)) return "remediation-implementation";
  if (/Gap|差距|缺口|合规程度|风险|风险等级|是否满足|覆盖.*外规|满足.*要求/i.test(text)) return "regulation-gap-analysis";
  if (/映射|匹配|内规|内部制度|覆盖|承接|复核|低置信度|MAP|mapping/i.test(text)) return "regulatory-mapping";
  return "regulatory-identification";
}

function selectSkillSequence(text, selectedSkill) {
  if (/查询|查看已有|之前的分析|已有 Gap|已有Gap|历史结果|不要重新执行/i.test(text)) return [];
  if (/完成.*(全面内化|完整内化)|完整五步|完整外规内化|全面内化|映射.*Gap.*整改|制度映射.*Gap.*整改/i.test(text)) {
    return [
      "regulatory-identification",
      "regulatory-decomposer",
      "regulatory-mapping",
      "regulation-gap-analysis",
      "remediation-implementation"
    ];
  }
  if (/该制度是否满足|是否满足监管要求|覆盖检查|合规程度|当前制度是否|这个制度是否|覆盖当前外规|覆盖.*要求/i.test(text)) {
    return ["regulatory-mapping", "regulation-gap-analysis"];
  }
  if (/生成.*(整改|修订)|整改方案|起草制度|系统改造|控制点/i.test(text)) {
    return ["regulation-gap-analysis", "remediation-implementation"];
  }
  return [selectedSkill];
}

function selectAgentBehavior(text, skillSequence) {
  if (/查询|查看已有|之前的分析|已有 Gap|已有Gap|历史结果|不要重新执行|为什么|是什么意思|有哪些|哪些|是否|覆盖哪些|属于什么|责任部门/i.test(text)) {
    if (/运行|执行完整|完整五步|创建任务|正式报告|生成正式|扫描最近|批量/i.test(text)) return "execute";
    return /比较|判断|分析|映射|Gap|差距|整改建议|修订建议|影响哪些制度|覆盖当前外规/i.test(text) ? "analyze" : "answer";
  }
  if (/扫描最近|运行|执行完整|完整五步|创建任务|生成正式|正式整改方案|下载|交付包|批量/i.test(text)) return "execute";
  if (/比较|判断|分析|映射|Gap|差距|整改|修订|影响|覆盖|提取/i.test(text)) return "analyze";
  return skillSequence.length > 1 ? "analyze" : "answer";
}
