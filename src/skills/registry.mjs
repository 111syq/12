const rawSkillRegistry = [
  {
    id: "regulatory-identification",
    name: "监管识别",
    version: "1.2.0",
    scenario: "regulatory-internalization",
    status: "active",
    description: "外规内化第1步：从多监管机构发现候选文件，获取原文，形成分类摘要和来源证据。",
    trigger_conditions: ["监管识别", "新规扫描", "监管新规", "外规分类", "regulatory identification"],
    input_schema: {
      regulator: "NFRA | PBOC | SAFE | CSRC | HKMA | all",
      lookbackDays: "number",
      businessDomain: "string",
      documentType: "string[]"
    },
    preconditions: ["可访问监管来源或已有外规原文", "需要记录来源 URL、抓取时间和正文完整性"],
    standard_operating_procedure: [
      "按监管机构生成检索任务",
      "逐条获取原文，不以标题替代全文",
      "抽取文号、发布日期、生效日期、适用范围和强义务条款",
      "分类到资本管理、消费者保护、数据治理、反洗钱、关联交易、信息科技、外汇管理等类别",
      "输出候选文件清单、摘要和来源证据"
    ],
    tools: ["WebFetch adapter", "regulatory source parser", "document evidence hasher"],
    data_requirements: ["regulator source list", "business taxonomy", "source evidence index"],
    output_schema: ["RegulatoryDocument[]", "EvidenceReference[]", "classification_summary"],
    exception_policy: ["原文获取失败时标记为原文待核验，不得进入最终交付", "转载来源只能作为临时证据"],
    quality_control_rules: ["来源 URL 必须存在", "发布日期和生效日期需区分", "每条候选必须有正文完整性状态"],
    human_review_rules: ["监管相关性低于中等时需人工确认是否进入后续流程"],
    artifact_templates: ["regulatory_latest.md", "regulatory_sources.json"],
    audit_fields: ["sourceUrl", "capturedAt", "fileHash", "scannerVersion"],
    runs: 28,
    successRate: 0.93,
    avgDurationMinutes: 6,
    updatedAt: "2026-06-26"
  },
  {
    id: "regulatory-decomposer",
    name: "监管解读",
    version: "2.1.0",
    scenario: "regulatory-internalization",
    status: "active",
    description: "外规内化第2步：将监管文件拆解为统一 RegulatoryObligation，并输出五维义务库。",
    trigger_conditions: ["监管拆解", "义务拆解", "五维拆解", "监管义务提取", "regulatory decomposition"],
    input_schema: {
      regulatoryDocumentId: "string",
      originalText: "string",
      sourceEvidence: "EvidenceReference[]"
    },
    preconditions: ["监管识别已完成", "外规原文或经标记的临时摘要可用"],
    standard_operating_procedure: [
      "按条文结构拆分并合并编号子项",
      "识别 mandatory/prohibited/restricted/authorized/procedural/general 义务类型",
      "抽取主体、动作、对象、条件、频率和时限",
      "生成监管意图、监管要求、适用对象、操作要求、检查重点五维结构",
      "建立外规文件到义务的证据索引和知识图谱节点"
    ],
    tools: ["clause parser", "NLP action extractor", "legal context adapter", "schema validator"],
    data_requirements: ["regulatory document", "legal term dictionary", "action verb taxonomy"],
    output_schema: ["RegulatoryObligation[]", "obligation_graph.json", "decomposition_report.html"],
    exception_policy: ["条款无法解析时进入 blocked 输入检查，不得跳过必填字段", "NPL 字段统一校正为 NLP 兼容字段"],
    quality_control_rules: ["不得存在无 obligationId 的义务", "义务必须带条款号和原文摘录", "五维字段至少三维可解释"],
    human_review_rules: ["禁止性、高处罚风险或原文不完整义务需要人工抽检"],
    artifact_templates: ["obligation_library.json", "decomposition_report.html"],
    audit_fields: ["skillVersion", "schemaVersion", "modelOrTool", "generatedAt"],
    runs: 22,
    successRate: 0.91,
    avgDurationMinutes: 11,
    updatedAt: "2026-06-26"
  },
  {
    id: "regulatory-mapping",
    name: "制度映射",
    version: "3.0.0",
    scenario: "regulatory-internalization",
    status: "active",
    description: "外规内化第3步：以制度条款为粒度，使用 BM25、BGE、关键词、COSO、处罚标签五信号建立映射关系。",
    trigger_conditions: ["制度映射", "外规映射", "条款关联", "映射矩阵", "internal regulation matching"],
    input_schema: {
      obligations: "RegulatoryObligation[]",
      internalPolicyClauses: "InternalPolicyClause[]",
      thresholds: "MappingThresholds"
    },
    preconditions: ["监管义务库已通过 Schema 校验", "内规制度库至少包含条款文本、版本、部门和标签"],
    standard_operating_procedure: [
      "对内规制度进行条款级切片",
      "用五信号召回候选条款并计算 finalScore",
      "区分候选相关度、映射置信度、人工确认状态和 Gap 满足度",
      "高置信度可自动确认，中低置信度进入人工复核",
      "输出映射矩阵、候选明细、复核记录和证据索引"
    ],
    tools: ["BM25 matcher", "BGE embedding adapter", "keyword jaccard", "COSO alignment", "penalty tag boost"],
    data_requirements: ["internal taxonomy", "policy clause library", "obligation library", "review user identity"],
    output_schema: ["MappingLink[]", "mapping_matrix.xlsx", "mapping_matrix.json"],
    exception_policy: ["低置信度未复核不得进入最终 Gap 结论", "无匹配需区分制度缺失、召回失败和资料不完整"],
    quality_control_rules: ["不得存在孤立映射", "低置信度必须有复核状态", "映射证据必须同时引用外规和内规"],
    human_review_rules: ["low 必须复核", "medium 建议复核", "排除候选必须记录理由"],
    artifact_templates: ["mapping_matrix.xlsx", "mapping_preview.html", "mapping_review_record.json"],
    audit_fields: ["mappingId", "previousDecision", "newDecision", "reviewedBy", "reviewedAt"],
    runs: 34,
    successRate: 0.88,
    avgDurationMinutes: 18,
    updatedAt: "2026-06-26"
  },
  {
    id: "regulation-gap-analysis",
    name: "Gap 分析",
    version: "2.4.0",
    scenario: "regulatory-internalization",
    status: "active",
    description: "外规内化第4步：只消费已确认映射关系，判断满足、部分满足、未满足或资料不足并形成风险评级。",
    trigger_conditions: ["Gap分析", "制度差距分析", "合规差距", "制度对标", "Regulation Gap Analysis"],
    input_schema: {
      obligations: "RegulatoryObligation[]",
      mappingLinks: "MappingLink[]",
      internalClauses: "InternalPolicyClause[]",
      evidence: "EvidenceReference[]"
    },
    preconditions: ["制度映射已完成或明确无匹配", "低置信度映射已复核", "不得重新从原始文档做模糊匹配"],
    standard_operating_procedure: [
      "读取已确认的 RegulatoryObligation 和 MappingLink",
      "逐条比较监管要求和内规承接程度",
      "输出满足度、Gap 类型、风险理由和证据完整度",
      "为部分满足和未满足项生成整改建议",
      "把页面 KPI、报告和数据包统一到同一任务版本"
    ],
    tools: ["semantic comparison", "risk factor scorer", "schema validator", "report renderer"],
    data_requirements: ["confirmed mappings", "internal policy clauses", "evidence index"],
    output_schema: ["GapItem[]", "gap_analysis.html", "gap_analysis.docx", "gap_items.json"],
    exception_policy: ["资料不足不得直接判定未满足", "未经复核的低置信度映射会阻断最终结论"],
    quality_control_rules: ["Gap 必须引用外规条款", "Gap 必须引用内规条款或明确无匹配", "风险评级必须有依据"],
    human_review_rules: ["高风险 Gap 需人工确认", "资料不足项需人工补料或确认范围限制"],
    artifact_templates: ["gap_analysis.html", "gap_analysis.docx", "gap_items.json"],
    audit_fields: ["gapId", "mappingVersion", "riskBasis", "generatedAt"],
    runs: 31,
    successRate: 0.9,
    avgDurationMinutes: 14,
    updatedAt: "2026-06-26"
  },
  {
    id: "remediation-implementation",
    name: "整改落地",
    version: "1.5.0",
    scenario: "regulatory-internalization",
    status: "active",
    description: "外规内化第5步：把 Gap 结果转化为制度、流程、系统、控制点四维整改行动和制度草案。",
    trigger_conditions: ["整改落地", "整改建议", "制度起草", "修订制度", "remediation implementation"],
    input_schema: {
      gapItems: "GapItem[]",
      taskPlan: "TaskPlan",
      targetTimeline: "ProjectTimeline"
    },
    preconditions: ["Gap 分析已完成", "只处理部分满足、未满足或经人工确认需要整改的事项"],
    standard_operating_procedure: [
      "读取 Gap 清单和风险级别",
      "映射到制度、流程、系统、控制点四维整改矩阵",
      "按外规生效日、风险级别和用户计划推导目标日期",
      "起草制度修订条款和控制点证据要求",
      "形成整改行动计划、责任部门、里程碑和交付物清单"
    ],
    tools: ["remediation planner", "policy draft generator", "control point designer", "artifact generator"],
    data_requirements: ["GapItem[]", "department ownership map", "project calendar"],
    output_schema: ["RemediationAction[]", "remediation_plan.docx", "policy_drafts.docx"],
    exception_policy: ["高风险整改必须审批", "整改建议必须能回溯至 Gap 和监管依据"],
    quality_control_rules: ["整改行动必须有 gapId", "制度草案必须引用监管依据", "高风险事项必须有审核状态"],
    human_review_rules: ["urgent/high 优先级需要审批人确认", "制度草案发布前进入法务/合规复核"],
    artifact_templates: ["remediation_plan.docx", "policy_drafts.docx", "remediation_actions.json"],
    audit_fields: ["actionId", "gapId", "ownerDepartment", "reviewStatus", "targetDate"],
    runs: 16,
    successRate: 0.86,
    avgDurationMinutes: 12,
    updatedAt: "2026-06-26"
  }
];

const skillDirectoryById = {
  "regulatory-identification": "skills/regulatory-identification",
  "regulatory-decomposer": "skills/regulatory-decomposer",
  "regulatory-mapping": "skills/regulatory-mapping",
  "regulation-gap-analysis": "skills/regulation-gap-analysis",
  "remediation-implementation": "skills/remediation-implementation"
};

export const skillRegistry = rawSkillRegistry.map((skill, index) => ({
  ...skill,
  displayName: skill.displayName || skill.name,
  triggers: skill.triggers || skill.trigger_conditions,
  enabled: skill.enabled ?? skill.status === "active",
  order: index + 1,
  prerequisites: skill.prerequisites || skill.preconditions,
  acceptedInputs: skill.acceptedInputs || skill.input_schema,
  outputSchema: skill.outputSchema || skill.output_schema,
  executor: skill.executor || {
    type: "demo-orchestrator",
    provider: "deterministic",
    mode: "structured-demo"
  },
  timeout: skill.timeout || 900,
  retryPolicy: skill.retryPolicy || {
    maxAttempts: 2,
    backoffSeconds: 30,
    retryableErrors: ["timeout", "tool_unavailable", "transient_parse_error"]
  },
  type: skill.type || "core",
  locked: true,
  skillDirectory: skillDirectoryById[skill.id]
}));

export function getSkill(id) {
  return skillRegistry.find((skill) => skill.id === id);
}
