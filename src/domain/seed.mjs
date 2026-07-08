import { skillRegistry } from "../skills/registry.mjs";
import { extensionHomeModules } from "./home-modules.mjs";
import { llmConfig, mappingThresholds, skillOrder } from "./config.mjs";
import { calculateGaps } from "./gap-engine.mjs";
import { generateRemediationActions } from "./remediation-engine.mjs";
import { runQualityChecks } from "./qc-engine.mjs";

const now = "2026-07-07T10:16:00+08:00";

function evidence(evidenceId, sourceName, sourceLocator, excerpt) {
  return {
    evidenceId,
    sourceType: "document",
    sourceTitle: sourceName,
    sourceName,
    sourceLocator,
    sourceUrl: "https://www.pbc.gov.cn/tiaofasi/144941/3581332/5438200/index.html",
    fileHash: `sha256-demo-${evidenceId}`,
    contentHash: `sha256-demo-${evidenceId}`,
    capturedAt: "2026-07-07T09:40:00+08:00",
    excerpt,
    quotedText: excerpt,
    isAuthoritative: true,
    linkStatus: "reachable_in_demo",
    contentCompleteness: "known_excerpt",
    isDemo: true
  };
}

const regulatoryEvidence = [
  evidence("EV-REG-001", "人民银行令〔2026〕第4号", "第3条", "托管机构应当建立覆盖账户、资金、信息和外包的持续性内控机制。"),
  evidence("EV-REG-002", "人民银行令〔2026〕第4号", "第5条", "托管机构不得将客户资产与自有资产混同管理。"),
  evidence("EV-REG-003", "人民银行令〔2026〕第4号", "第8条", "涉及关联方产品的托管业务应当开展穿透识别和利益冲突评估。"),
  evidence("EV-REG-004", "人民银行令〔2026〕第4号", "第12条", "托管业务相关数据处理应当落实最小必要、分级授权和安全留痕。")
];

const supplementalRegulatoryDocuments = [
  {
    documentId: "REG-COMPILATION-CUSTODY",
    title: "商业银行资产托管法律汇编",
    documentNumber: "汇编资料",
    regulator: "多监管机构",
    publishDate: "未标明",
    effectiveDate: "多版本",
    documentType: "法律汇编",
    fileType: "DOCX",
    businessCategory: "托管业务",
    status: "样例资料",
    sourceUrl: "work/extracted_materials.md",
    applicableScope: "商业银行资产托管业务",
    summary: "旧 Skill 中提及的托管业务外规汇编基准，已知包含多份外规；当前仅迁移目录级信息。",
    sourceStatus: "catalog_only",
    contentCompleteness: "catalog_only",
    businessRelevance: "high",
    sourceEvidence: []
  },
  {
    documentId: "REG-BOND-CSD-SETTLEMENT",
    title: "银行间债券市场债券登记托管结算管理办法",
    documentNumber: "目录样例",
    regulator: "中国人民银行",
    publishDate: "未导入",
    effectiveDate: "未导入",
    documentType: "管理办法",
    fileType: "catalog",
    businessCategory: "资本管理",
    status: "待补全文",
    sourceUrl: "旧 Demo / Skill 目录迁移",
    applicableScope: "银行间债券市场登记、托管、结算业务",
    summary: "旧资料要求保留的外规目录项；未发现可导入全文，未伪造条款。",
    sourceStatus: "catalog_only",
    contentCompleteness: "metadata_only",
    businessRelevance: "medium",
    sourceEvidence: []
  },
  {
    documentId: "REG-CUSTODY-BUSINESS-GUIDE",
    title: "商业银行托管业务指引",
    documentNumber: "目录样例",
    regulator: "国家金融监督管理总局",
    publishDate: "未导入",
    effectiveDate: "未导入",
    documentType: "指引",
    fileType: "catalog",
    businessCategory: "托管业务",
    status: "待补全文",
    sourceUrl: "旧 Demo / Skill 目录迁移",
    applicableScope: "商业银行托管业务",
    summary: "旧资料要求保留的外规目录项；未发现可导入全文，未伪造条款。",
    sourceStatus: "catalog_only",
    contentCompleteness: "metadata_only",
    businessRelevance: "high",
    sourceEvidence: []
  },
  {
    documentId: "REG-FUND-CUSTODY-2020",
    title: "证券投资基金托管业务管理办法（2020）",
    documentNumber: "目录样例",
    regulator: "中国证券监督管理委员会",
    publishDate: "2020",
    effectiveDate: "未导入",
    documentType: "管理办法",
    fileType: "catalog",
    businessCategory: "消费者保护",
    status: "待补全文",
    sourceUrl: "旧 Demo / Skill 目录迁移",
    applicableScope: "证券投资基金托管业务",
    summary: "旧资料要求保留的外规目录项；未发现可导入全文，未伪造条款。",
    sourceStatus: "catalog_only",
    contentCompleteness: "metadata_only",
    businessRelevance: "high",
    sourceEvidence: []
  }
];

const obligationSeeds = [
  ["OBL-001", "第三条", "mandatory", ["托管机构"], "建立", "覆盖账户、资金、信息和外包的持续性内控机制", "持续", "内控框架"],
  ["OBL-002", "第四条", "procedural", ["托管机构"], "审查", "客户身份和账户开立资料", "开户前", "反洗钱"],
  ["OBL-003", "第五条", "prohibited", ["托管机构"], "禁止", "客户资产与自有资产混同管理", "持续", "资产隔离"],
  ["OBL-004", "第六条", "mandatory", ["托管机构"], "披露", "托管业务重大风险和利益冲突事项", "发生后5个工作日内", "信息披露"],
  ["OBL-005", "第七条", "restricted", ["托管机构"], "限制", "高风险产品准入和风险准备金使用", "准入前", "风险准备金"],
  ["OBL-006", "第八条", "mandatory", ["托管机构"], "识别", "关联方产品和关联交易关系", "业务受理前", "关联交易"],
  ["OBL-007", "第九条", "mandatory", ["托管机构"], "保存", "托管业务数据处理和访问日志", "不少于10年", "数据安全"],
  ["OBL-008", "第十条", "procedural", ["托管机构"], "启动", "重大运营事件应急处置流程", "2小时内", "应急管理"],
  ["OBL-009", "第十一条", "mandatory", ["托管机构"], "处理", "客户投诉和争议事项", "15个工作日内", "消费者保护"],
  ["OBL-010", "第十二条", "mandatory", ["托管机构"], "留存", "外包管理和服务连续性证据", "持续", "外包管理"],
  ["OBL-011", "第十三条", "procedural", ["托管机构"], "尽调", "管理人准入和持续风险画像", "准入前及持续", "尽职调查"],
  ["OBL-012", "第十四条", "mandatory", ["托管机构"], "监测", "资金划拨和估值核算异常", "每日", "资金安全"],
  ["OBL-013", "第十五条", "mandatory", ["托管机构"], "报送", "重大违规风险和整改进展", "发现后3个工作日内", "监管报送"],
  ["OBL-014", "第十六条", "prohibited", ["托管机构"], "不得", "利用托管信息为关联方输送利益", "持续", "利益冲突"],
  ["OBL-015", "第十七条", "mandatory", ["托管机构"], "建立", "负面清单和禁止性业务控制", "制度发布后30日内", "负面清单"],
  ["OBL-016", "第十八条", "mandatory", ["托管机构"], "保护", "客户资金和投资者权益", "持续", "客户权益"],
  ["OBL-017", "第十九条", "procedural", ["托管机构"], "培训", "托管业务合规和反洗钱人员", "每年至少一次", "人员培训"],
  ["OBL-018", "第二十条", "mandatory", ["托管机构"], "评估", "内控制度有效性和版本适配性", "每年至少一次", "制度后评价"],
  ["OBL-019", "第二十一条", "mandatory", ["托管机构"], "改造", "系统权限、监测规则和留痕功能", "整改计划内", "系统控制"],
  ["OBL-020", "第二十二条", "procedural", ["托管机构"], "整改", "监管检查发现问题", "按监管要求期限", "整改闭环"]
];

const riskBasisByObligation = {
  "OBL-003": ["禁止性义务", "涉及客户资产隔离", "可能导致重大处罚"],
  "OBL-005": ["存在处罚风险", "涉及风险准备金", "制度依据不足"],
  "OBL-006": ["涉及关联交易", "影响多业务条线", "重复问题可能性高"],
  "OBL-007": ["涉及数据安全", "证据留存要求明确", "监管检查频率高"],
  "OBL-014": ["禁止性义务", "客户权益受影响", "利益输送风险"],
  "OBL-015": ["明确时限", "负面清单缺失", "影响准入控制"],
  "OBL-019": ["系统性风险", "影响监测自动化", "高风险整改需审批"]
};

function makeObligation(seed, index) {
  const [obligationId, clauseNumber, obligationType, subject, action, object, deadline, theme] = seed;
  const evidenceRef = regulatoryEvidence[index % regulatoryEvidence.length];
  return {
    obligationId,
    documentId: "REG-PBOC-2026-004",
    clauseId: `REG-PBOC-2026-004-${String(index + 1).padStart(2, "0")}`,
    clauseNumber,
    originalText: `${clauseNumber} ${subject.join("、")}应当围绕${theme}${action}${object}，并形成可追溯的执行证据。`,
    obligationType,
    subject,
    action,
    object,
    condition: index % 3 === 0 ? "适用于托管业务全流程" : "适用于相关业务场景",
    deadline,
    frequency: deadline.includes("每日") ? "daily" : deadline.includes("每年") ? "annual" : "event-driven",
    regulatoryIntent: {
      policyContext: "强化金融托管机构内控责任，压实外规到制度、流程和控制点的承接。",
      objective: `确保${theme}要求在托管业务中可执行、可检查、可追溯。`,
      riskConcern: riskBasisByObligation[obligationId]?.[0] || "内控制度承接不足",
      expectedOutcome: "形成条款级映射、证据留存和闭环整改机制。",
      upperLevelLaw: ["中国人民银行法", "商业银行内部控制指引"],
      revisionHistory: ["2026年强化穿透式监管和证据留存要求"],
      regulatoryTrend: ["从制度文本检查转向执行证据和持续监测"],
      judicialPractice: ["同类处罚多关注客户权益、资产隔离和数据留痕"]
    },
    applicableScope: {
      direct: ["托管业务部", "运营管理部"],
      indirect: index % 2 === 0 ? ["信息科技部", "合规管理部"] : ["风险管理部", "法律事务部"],
      exemptions: index === 4 ? ["经监管认可的过渡安排"] : []
    },
    operatingRequirements: [
      `建立${theme}责任分工`,
      `记录${action}${object}的执行证据`,
      "纳入月度内控检查和审计抽样"
    ],
    inspectionFocus: [
      "制度条款是否覆盖监管原文",
      "流程和系统证据是否完整",
      "高风险事项是否经过人工确认"
    ],
    sourceEvidence: [evidenceRef],
    riskBasis: riskBasisByObligation[obligationId] || ["是否存在明确时限", "是否影响多个业务", "是否已有制度承接"]
  };
}

const policySeeds = [
  ["POL-001", "托管业务管理办法", "2026.1", "托管业务部", "2026-01-15", ["托管", "账户", "资金", "披露"]],
  ["POL-002", "关联交易与利益冲突管理办法", "2025.3", "风险管理部", "2025-11-20", ["关联方", "利益冲突", "准入", "披露"]],
  ["POL-003", "信息科技与数据安全管理细则", "2025.6", "信息科技部", "2025-09-01", ["数据安全", "权限", "留痕", "系统"]],
  ["POL-004", "运营风险与控制点管理办法", "2026.0", "运营管理部", "2026-03-10", ["控制点", "应急", "外包", "证据"]],
  ["POL-005", "合规审查与制度后评价办法", "2025.2", "合规管理部", "2025-08-18", ["合规审查", "制度后评价", "整改", "培训"]]
];

const clauseTexts = [
  ["账户开立应完成客户身份识别、授权材料核验和反洗钱名单筛查，形成开户审查记录。", ["账户", "反洗钱"]],
  ["客户资产应独立建账、独立核算、独立保管，严禁与本行自有资产混同。", ["资产隔离", "资金安全"]],
  ["托管业务重大风险事项应在内部报告链路中登记，并向相关管理委员会披露。", ["披露", "风险"]],
  ["产品准入应完成风险评级、合同审查和托管职责边界确认。", ["准入", "产品"]],
  ["估值核算、资金划拨和清算交收应设置日常复核和异常处理记录。", ["估值", "资金"]],
  ["客户投诉应由专岗受理、限时反馈并保留处理记录。", ["投诉", "客户权益"]],
  ["业务资料、合同、划款指令和复核证据保存期限不得少于十年。", ["证据", "留存"]],
  ["托管业务人员应每年参加合规、反洗钱和岗位职责培训。", ["培训", "合规"]],
  ["关联方产品准入前应识别关联关系、交易结构和潜在利益冲突。", ["关联方", "利益冲突"]],
  ["关联交易应执行隔离墙管理，不得利用托管信息输送不当利益。", ["关联交易", "禁止"]],
  ["高风险关联交易应提交风险管理部和合规管理部复核。", ["高风险", "复核"]],
  ["关联方交易信息应纳入季度监测和管理层报告。", ["监测", "报告"]],
  ["产品关联方名单应动态维护，来源包括工商、合同和管理人声明。", ["名单", "数据"]],
  ["存在利益冲突的业务人员应执行回避安排。", ["回避", "控制"]],
  ["关联交易资料应留存交易目的、定价依据和审批记录。", ["证据", "审批"]],
  ["制度未覆盖的关联方新型交易应提交专题评估。", ["专题评估", "制度"]],
  ["系统账号应按岗位最小必要原则授权，并按季度复核。", ["权限", "系统"]],
  ["托管数据访问、导出、修改和删除操作应完整留痕。", ["数据安全", "留痕"]],
  ["重要数据出境、共享或外包处理应经过安全评估。", ["数据共享", "外包"]],
  ["生产系统监测规则应覆盖异常划款、重复指令和超限交易。", ["监测规则", "资金"]],
  ["系统变更应保留需求、测试、审批和上线验证材料。", ["系统变更", "证据"]],
  ["重大故障应启动应急预案并在规定时间内报告。", ["应急", "报告"]],
  ["系统日志保存期限应满足监管和审计要求。", ["日志", "审计"]],
  ["敏感岗位操作应执行双人复核或事后抽检。", ["复核", "控制"]],
  ["关键控制点应明确控制目标、控制频率、责任人和证据要求。", ["控制点", "证据"]],
  ["外包服务商应完成准入评估、合同约束和持续监测。", ["外包", "持续监测"]],
  ["运营事件应按等级分类、限时处置并形成复盘报告。", ["运营事件", "复盘"]],
  ["风险指标突破阈值时应触发预警、升级和整改跟踪。", ["预警", "整改"]],
  ["重要流程应保留岗位分离和授权审批证据。", ["流程", "审批"]],
  ["控制点缺陷应进入问题台账并跟踪至关闭。", ["问题台账", "关闭"]],
  ["业务连续性演练应至少每年开展一次。", ["连续性", "演练"]],
  ["监管检查事项应纳入统一问题整改台账。", ["监管检查", "整改"]],
  ["制度发布前应完成合规审查、法律审查和业务影响评估。", ["合规审查", "法律"]],
  ["外规变化应触发制度适配性评估和修订建议。", ["外规变化", "制度评估"]],
  ["高风险制度缺陷应提交整改审批并明确责任部门。", ["高风险", "审批"]],
  ["整改措施应记录依据、责任人、目标日期、里程碑和验收标准。", ["整改", "里程碑"]],
  ["制度后评价应至少每年开展一次并形成报告。", ["后评价", "报告"]],
  ["监管报送事项应校验数据来源、口径和审批记录。", ["监管报送", "校验"]],
  ["合规培训计划应覆盖新规解读、案例警示和岗位要求。", ["培训", "新规"]],
  ["制度草案应保留外规依据和修订前后对照。", ["制度草案", "依据"]]
];

function makePolicies() {
  return policySeeds.map(([policyId, title, version, department, effectiveDate, tags]) => ({
    policyId,
    policyCode: `${policyId}-2026`,
    policyTitle: title,
    title,
    policyName: title,
    level: policyId === "POL-001" ? "基本制度" : "管理办法",
    businessDomain: tags[0] || "托管业务",
    responsibleDepartment: department,
    policyVersion: version,
    version,
    department,
    effectiveDate,
    status: policyId === "POL-002" ? "needs_revision" : "active",
    tags,
    sourceFileName: `${title}.docx`
  }));
}

function makeClauses() {
  return clauseTexts.map(([text, tags], index) => {
    const policy = policySeeds[Math.floor(index / 8)];
    const policyId = policy[0];
    return {
      internalClauseId: `IC-${String(index + 1).padStart(3, "0")}`,
      policyId,
      policyTitle: policy[1],
      policyVersion: policy[2],
      department: policy[3],
      effectiveDate: policy[4],
      clauseNumber: `第${(index % 8) + 1}条`,
      clauseTitle: tags[0],
      clauseText: text,
      tags: {
        system: policy[5],
        product: tags,
        control: index % 3 === 0 ? ["审批", "留痕"] : ["复核", "监测"],
        risk: index % 4 === 0 ? ["高风险"] : ["中低风险"],
        penalty: index % 5 === 0 ? ["处罚关注"] : [],
        problem: index % 6 === 0 ? ["历史问题"] : []
      },
      expired: policyId === "POL-002"
    };
  });
}

const mappingPlan = [
  ["OBL-001", "IC-025", 0.91],
  ["OBL-002", "IC-001", 0.89],
  ["OBL-003", "IC-002", 0.94],
  ["OBL-004", "IC-003", 0.72],
  ["OBL-005", "IC-004", 0.43],
  ["OBL-006", "IC-009", 0.66],
  ["OBL-007", "IC-018", 0.69],
  ["OBL-008", "IC-022", 0.86],
  ["OBL-009", "IC-006", 0.82],
  ["OBL-010", "IC-026", 0.61],
  ["OBL-011", "IC-004", 0.76],
  ["OBL-012", "IC-020", 0.88],
  ["OBL-013", "IC-038", 0.84],
  ["OBL-014", "IC-010", 0.79],
  ["OBL-015", "IC-016", 0.48],
  ["OBL-016", "IC-006", 0.78],
  ["OBL-017", "IC-039", 0.9],
  ["OBL-018", "IC-037", 0.87],
  ["OBL-019", "IC-020", 0.58],
  ["OBL-020", "IC-036", 0.86]
];

function makeScores(finalScore, index) {
  return {
    bm25: Number(Math.max(0.25, finalScore - 0.08 + (index % 3) * 0.02).toFixed(2)),
    embedding: Number(Math.max(0.28, finalScore - 0.04).toFixed(2)),
    keywordJaccard: Number(Math.max(0.2, finalScore - 0.12 + (index % 2) * 0.03).toFixed(2)),
    cosoAlignment: Number(Math.max(0.35, finalScore - 0.06).toFixed(2)),
    penaltyBoost: Number((index % 5 === 0 ? 0.12 : index % 4 === 0 ? 0.08 : 0.04).toFixed(2)),
    finalScore
  };
}

function confidenceFromScore(score) {
  if (score >= mappingThresholds.high) return "high";
  if (score >= mappingThresholds.medium) return "medium";
  return "low";
}

function makeMappings() {
  const pending = new Set(["OBL-005", "OBL-006", "OBL-010", "OBL-015", "OBL-019"]);
  return mappingPlan.map(([obligationId, internalClauseId, score], index) => {
    const confidence = confidenceFromScore(score);
    return {
      mappingId: `MAP-${String(index + 1).padStart(3, "0")}`,
      obligationId,
      internalClauseId,
      scores: makeScores(score, index),
      dimensions: {
        regulatoryIntent: ["监管目标", "风险关切"],
        regulatoryRequirement: ["主体", "动作", "对象"],
        applicableScope: index % 2 === 0 ? ["直接适用"] : ["间接适用", "部门协同"],
        operatingRequirement: ["流程", "证据", index % 3 === 0 ? "时限" : "频率"],
        inspectionFocus: ["制度覆盖", "执行证据", "控制点"]
      },
      confidence,
      decision: pending.has(obligationId)
        ? "manual_review_required"
        : confidence === "high"
          ? "confirmed"
          : "candidate",
      decisionReason: pending.has(obligationId)
        ? "五信号存在冲突或制度版本滞后，需要人工确认。"
        : confidence === "high"
          ? "五信号一致，自动进入确认候选。"
          : "中置信度候选，建议复核后进入 Gap。",
      reviewedBy: confidence === "high" ? "系统自动确认" : undefined,
      reviewedAt: confidence === "high" ? now : undefined,
      evidence: [
        {
          evidenceId: `EV-MAP-${String(index + 1).padStart(3, "0")}`,
          sourceType: "database",
          sourceName: "制度映射五信号引擎",
          sourceLocator: `${obligationId} -> ${internalClauseId}`,
          capturedAt: now,
          excerpt: `BM25/BGE/关键词/COSO/处罚标签融合得分 ${score}`
        }
      ],
      version: 1
    };
  });
}

function makeRegulationClauses(obligations) {
  return obligations.map((obligation) => ({
    clauseId: obligation.clauseId,
    documentId: obligation.documentId,
    clauseNumber: obligation.clauseNumber,
    chapterTitle: Number(obligation.obligationId.slice(-3)) <= 8 ? "总则与业务准入" : Number(obligation.obligationId.slice(-3)) <= 14 ? "持续管理与风险控制" : "整改、报送与附则",
    title: obligation.object,
    originalText: obligation.originalText,
    pageLocator: obligation.sourceEvidence?.[0]?.sourceLocator || obligation.clauseNumber,
    obligationIds: [obligation.obligationId],
    sourceEvidence: obligation.sourceEvidence
  }));
}

function makeTask() {
  const steps = skillOrder.map((skillId, index) => ({
    stepId: `STEP-${index + 1}`,
    skill: skillId,
    name: skillRegistry.find((skill) => skill.id === skillId)?.name || skillId,
    required: true,
    status: index < 2 ? "completed" : index === 2 ? "review_required" : "blocked",
    progress: index < 2 ? 100 : index === 2 ? 72 : 0,
    startedAt: index < 3 ? now : undefined,
    completedAt: index < 2 ? now : undefined,
    humanGate: skillId === "regulatory-mapping" ? "low-confidence-mapping-review" : skillId === "remediation-implementation" ? "high-risk-remediation-approval" : undefined,
    inputs: index === 0 ? ["regulator source list"] : index === 1 ? ["REG-PBOC-2026-004"] : ["RegulatoryObligation[]", "InternalPolicyClause[]"],
    outputs: index < 2 ? ["validated output saved"] : []
  }));
  return {
    taskId: "TASK-2026-0001",
    name: "PBOC令〔2026〕第4号 / 托管业务外规内化",
    goal: "完成外规内化分析并交付映射矩阵、Gap 报告和整改建议。",
    command: "请分析人民银行令〔2026〕第4号，结合现有托管业务制度库完成外规内化。",
    scenario: "regulatory-internalization",
    status: "review_required",
    runMode: "strict",
    reportMode: "formal",
    reportStatus: "blocked_by_review",
    targetDocumentId: "REG-PBOC-2026-004",
    policyScope: "托管业务制度库",
    owner: "合规经理",
    currentStep: "regulatory-mapping",
    progress: 46,
    project: "某股份制银行托管业务内控提升",
    dataEnvironment: "Demo Sandbox / 脱敏制度库",
    requestedOutputs: ["mapping_matrix.xlsx", "gap_analysis.html", "remediation_plan.docx", "delivery_bundle.zip"],
    plan: {
      taskId: "TASK-2026-0001",
      goal: "完成外规内化分析并交付报告",
      scenario: "regulatory-internalization",
      runMode: "strict",
      executionMode: "full-five-step",
      requestedOutputs: ["mapping_matrix.xlsx", "gap_analysis.html", "remediation_plan.docx"],
      steps: skillOrder.map((skill) => ({
        skill,
        required: true,
        humanGate: skill === "regulatory-mapping" ? "low-confidence-mapping-review" : skill === "remediation-implementation" ? "high-risk-remediation-approval" : undefined
      }))
    },
    steps,
    blockingReason: "5 条低置信度或版本滞后映射等待人工复核。",
    pendingHumanActions: ["复核低置信度映射", "确认无匹配是否为资料不足"],
    artifacts: [],
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

function makeEvents() {
  return [
    ["EVT-001", "TASK-2026-0001", "queued", "已识别为外规内化完整五步任务，制度映射为流程中枢。"],
    ["EVT-002", "TASK-2026-0001", "completed", "监管识别完成：确认人民银行令〔2026〕第4号，来源已记录。"],
    ["EVT-003", "TASK-2026-0001", "completed", "监管解读完成：生成 20 条结构化监管义务。"],
    ["EVT-004", "TASK-2026-0001", "review_required", "制度映射发现 5 条低置信度或版本冲突候选，进入人工复核。"]
  ].map(([eventId, taskId, type, message]) => ({
    eventId,
    taskId,
    type,
    message,
    createdAt: now,
    source: "Skill Orchestrator"
  }));
}

function makeAuditLogs() {
  return [
    {
      auditId: "AUD-001",
      taskId: "TASK-2026-0001",
      entityType: "task",
      entityId: "TASK-2026-0001",
      action: "seeded",
      actor: "Codex Demo Seeder",
      before: null,
      after: "review_required",
      evidenceId: "EV-REG-001",
      createdAt: now
    },
    {
      auditId: "AUD-002",
      taskId: "TASK-2026-0001",
      entityType: "mapping",
      entityId: "MAP-005",
      action: "review_gate_opened",
      actor: "Skill Orchestrator",
      before: "candidate",
      after: "manual_review_required",
      evidenceId: "EV-MAP-005",
      createdAt: now
    }
  ];
}

export function makeSeedState() {
  const obligations = obligationSeeds.map(makeObligation);
  const regulationClauses = makeRegulationClauses(obligations);
  const internalPolicies = makePolicies();
  const internalPolicyClauses = makeClauses();
  const mappingLinks = makeMappings();
  const state = {
    meta: {
      appName: "监管内化智能体平台",
      sourceDemo: "https://regulation.zeabur.app",
      llmMode: llmConfig.mode,
      llmProvider: llmConfig.provider,
      llmModel: llmConfig.model,
      llmBaseUrlConfigured: llmConfig.baseUrlConfigured,
      llmApiKeyConfigured: llmConfig.apiKeyConfigured,
      llmHealth: {
        status: llmConfig.mode === "external" ? "configured" : "demo",
        provider: llmConfig.provider,
        model: llmConfig.model,
        checkedAt: now
      },
      workspaceInventory: {
        localSourceFound: false,
        currentWorkspace: "empty generated workspace",
        onlineDemoObserved: [
          "线上 Demo 顶部导航、中央查询入口和 Skills 设置页可用",
          "已有尽职调查、风险监测、外规内化和样例任务能力需要保留",
          "截图中的思考过程需改为执行过程，避免展示隐藏推理"
        ],
        limitation: "当前会话目录初始为空，已复用相邻本地 Demo 底座生成可运行升级版。"
      },
      generatedAt: now,
      schemaVersion: "regulatory-internalization.v2"
    },
    thresholds: mappingThresholds,
    homeModules: extensionHomeModules,
    skillManifests: skillRegistry,
    skillDefinitions: skillRegistry,
    tasks: [makeTask()],
    activeTaskId: "TASK-2026-0001",
    taskRuns: [
      {
        taskRunId: "RUN-2026-0001",
        taskId: "TASK-2026-0001",
        status: "review_required",
        startedAt: "2026-07-07T09:55:00+08:00",
        completedAt: null
      }
    ],
    skillRuns: [],
    stepRuns: [],
    workflowEvents: makeEvents(),
    regulatoryDocuments: [
      {
        documentId: "REG-PBOC-2026-004",
        title: "人民银行令〔2026〕第4号",
        documentNumber: "人民银行令〔2026〕第4号",
        regulator: "中国人民银行",
        publishDate: "2026-05-26",
        effectiveDate: "2026-07-01",
        documentType: "部门规章",
        fileType: "HTML",
        businessCategory: "托管业务",
        status: "已生效",
        sourceUrl: "https://www.pbc.gov.cn/tiaofasi/144941/3581332/5438200/index.html",
        applicableScope: "金融机构托管业务及相关运营、科技、合规条线",
        summary: "围绕托管业务内控、资产隔离、关联交易、数据安全和整改闭环提出条款级要求。",
        sourceStatus: "official_text_available",
        contentCompleteness: "full_text",
        businessRelevance: "high",
        sourceEvidence: regulatoryEvidence
      },
      ...supplementalRegulatoryDocuments
    ],
    regulationClauses,
    regulatoryObligations: obligations,
    internalPolicies,
    internalPolicyClauses,
    mappingLinks,
    reviewDecisions: [],
    gapItems: calculateGaps({ regulatoryObligations: obligations, internalPolicyClauses, mappingLinks }),
    remediationActions: [],
    artifacts: [],
    evidence: regulatoryEvidence,
    sourceEvidence: regulatoryEvidence,
    tagTaxonomy: {
      sourceType: "uploaded_reference",
      sourcePath: "work/extracted_materials.md",
      isDemo: true,
      isAuthoritative: false,
      contentCompleteness: "summary_only",
      migrationBatchId: "MIG-2026-07-07-002",
      note: "旧资料中存在 6 大类、2,283 条标签的基准信息；未发现可完整导入的标签明细文件，因此不生成虚假 2,283 条记录。",
      categories: ["制度分类", "产品标签", "控制分类", "风险分类", "监管处罚", "问题词条"]
    },
    dueDiligenceSamples: [
      {
        sampleId: "DD-001",
        title: "私募基金管理人准入尽调",
        status: "已接入",
        sourceType: "legacy_demo_public_page",
        sourceUrl: "https://regulation.zeabur.app/",
        summary: "旧 Demo 显示面向托管业务的管理人准入尽调、画像、动态风险监测、尽调报告与知识中心。"
      }
    ],
    riskMonitoringSamples: [
      {
        sampleId: "RM-001",
        title: "托管业务控制点持续监测",
        status: "已接入",
        sourceType: "legacy_demo_public_page",
        sourceUrl: "https://regulation.zeabur.app/",
        summary: "旧 Demo 显示覆盖托管业务日常运营全流程的控制点监测和风险预警。"
      }
    ],
    agentSessions: [
      {
        sessionId: "SES-2026-0001",
        userId: "demo",
        taskId: "TASK-2026-0001",
        activeModule: "internalization",
        activeSkill: "regulatory-mapping",
        regulationId: "REG-PBOC-2026-004",
        policyIds: ["POL-001", "POL-002", "POL-003", "POL-004", "POL-005"],
        clauseId: "REG-PBOC-2026-004-06",
        gapId: "GAP-006",
        generatedArtifacts: [],
        status: "active",
        createdAt: now,
        updatedAt: now
      }
    ],
    agentMessages: [
      {
        messageId: "MSG-2026-0001",
        sessionId: "SES-2026-0001",
        role: "assistant",
        activeSkill: "regulatory-mapping",
        content: "执行过程已暂停在制度映射复核节点，5 条低置信度候选等待人工确认。",
        citations: ["MAP-005", "MAP-006", "MAP-010", "MAP-015", "MAP-019"],
        createdAt: now
      }
    ],
    auditLogs: makeAuditLogs(),
    failures: []
  };
  for (const collectionName of [
    "regulatoryDocuments",
    "regulationClauses",
    "regulatoryObligations",
    "internalPolicies",
    "internalPolicyClauses",
    "mappingLinks",
    "gapItems",
    "remediationActions",
    "evidence",
    "sourceEvidence",
    "dueDiligenceSamples",
    "riskMonitoringSamples"
  ]) {
    for (const item of state[collectionName] || []) item.isDemo = true;
  }
  for (const mapping of state.mappingLinks) {
    mapping.reviewStatus = mapping.decision === "manual_review_required" ? "review_required" : mapping.decision;
    mapping.reviewer = mapping.reviewedBy || "";
    mapping.reviewComment = mapping.decisionReason;
    mapping.createdAt = now;
    mapping.updatedAt = now;
    mapping.regulationId = "REG-PBOC-2026-004";
    mapping.externalClauseId = obligations.find((item) => item.obligationId === mapping.obligationId)?.clauseId;
    mapping.policyClauseId = mapping.internalClauseId;
    mapping.mappingDimension = "five_dimension";
  }
  state.stepRuns = state.tasks[0].steps.slice(0, 3).map((step, index) => ({
    stepRunId: `STEP-RUN-${String(index + 1).padStart(3, "0")}`,
    taskId: "TASK-2026-0001",
    stepId: step.stepId,
    skill: step.skill,
    skillRunId: `SKILL-RUN-${String(index + 1).padStart(3, "0")}`,
    sessionId: "SES-2026-0001",
    inputSnapshot: { taskId: "TASK-2026-0001", mode: "strict", inputs: step.inputs },
    outputSnapshot: { outputs: step.outputs, status: step.status },
    startedAt: step.startedAt || now,
    completedAt: step.completedAt || null,
    status: step.status,
    error: null,
    retryCount: 0,
    sourceEvidenceIds: regulatoryEvidence.map((item) => item.evidenceId),
    artifactIds: [],
    reviewStatus: step.status === "review_required" ? "pending_review" : "not_required",
    version: 1
  }));
  state.skillRuns = state.stepRuns.map((run) => ({
    skillRunId: run.skillRunId,
    taskId: run.taskId,
    stepRunId: run.stepRunId,
    stepId: run.stepId,
    skillId: run.skill,
    sessionId: run.sessionId,
    inputSnapshot: run.inputSnapshot,
    outputSnapshot: run.outputSnapshot,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    status: run.status,
    error: run.error,
    retryCount: run.retryCount,
    sourceEvidenceIds: run.sourceEvidenceIds,
    artifactIds: run.artifactIds,
    reviewStatus: run.reviewStatus,
    version: run.version
  }));
  state.reviewRecords = state.reviewDecisions;
  state.remediationActions = generateRemediationActions(state.gapItems, state.regulatoryObligations);
  for (const action of state.remediationActions) action.isDemo = true;
  state.qualityChecks = runQualityChecks(state);
  return state;
}
