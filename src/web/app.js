const app = document.querySelector("#app");

let state = null;
let activeSessionId = null;
let selectedSkillId = "regulatory-identification";
let selectedGapId = "GAP-006";
let selectedRegulationId = "REG-PBOC-2026-004";
let selectedPolicyId = "POL-001";
let selectedMappingId = "MAP-005";
let selectedEvidenceId = null;
let evidenceDetail = null;
let collapsedAgents = new Set();
let skillQuery = "";
let regulationQuery = "";
let policyQuery = "";
let taskQuery = "";
let taskStatusFilter = "all";
const sessionByContext = new Map();
let darkMode = false;
let selectedAgentTab = "process";
let selectedMockCitation = null;

const AGENT_SESSION_STORAGE_KEY = "regulatory-static-agent-sessions";
const STATIC_DEMO_NOTICE = "当前为静态演示模式，分析结果基于内置演示数据生成。";

const fixedCoreModules = [
  {
    id: "regulations",
    title: "外规中心",
    description: "查看、上传和识别外部监管文件，追踪监管机构、发布日期、生效日期及适用范围。",
    icon: "file-search",
    route: "/workspace/regulations",
    status: "已启用",
    accentType: "blue"
  },
  {
    id: "policies",
    title: "内部制度",
    description: "管理内部制度、办法、流程及操作规程，支持按章节和条款查询。",
    icon: "book-open",
    route: "/workspace/policies",
    status: "已启用",
    accentType: "green"
  },
  {
    id: "internalization",
    title: "监管内化",
    description: "执行监管识别、监管解读、制度映射、Gap 分析和整改落地五步闭环。",
    icon: "workflow",
    route: "/workspace/internalization",
    status: "核心流程",
    accentType: "indigo"
  }
];

const recommendedQuestions = [
  "扫描最近七天的监管新规",
  "解读我上传的监管文件",
  "将这份外规映射到内部制度",
  "比较外规与内部制度的差距",
  "根据 Gap 清单生成整改方案"
];

const stepOrder = [
  "regulatory-identification",
  "regulatory-decomposer",
  "regulatory-mapping",
  "regulation-gap-analysis",
  "remediation-implementation"
];

const mockAgentKnowledge = {
  regulation: {
    id: "REG-PBOC-2026-004",
    title: "人民银行令〔2026〕第4号",
    regulator: "中国人民银行",
    publishDate: "2026-05-26",
    effectiveDate: "2026-07-01"
  },
  policies: [
    "托管业务管理办法",
    "关联交易与利益冲突管理办法",
    "信息科技与数据安全管理细则",
    "运营风险与控制点管理办法",
    "合规审查与制度后评价办法"
  ],
  gaps: [
    { id: "GAP-006", title: "适用范围不足", risk: "高风险", area: "关联方产品", suggestion: "补充关联方穿透范围、审批触发条件、持续监测和证据留存要求。" },
    { id: "GAP-003", title: "流程留痕不足", risk: "中风险", area: "资产隔离", suggestion: "补充账户、核算、权限调整和异常处理的操作留痕。" },
    { id: "GAP-008", title: "系统控制不完整", risk: "中风险", area: "数据安全", suggestion: "增加权限校验、分级授权和操作日志字段。" }
  ],
  mappings: ["MAP-005", "MAP-006", "MAP-010", "MAP-015", "MAP-019"],
  citations: [
    { id: "CIT-REG-008", label: "[1] 《人民银行令〔2026〕第4号》第八条", sourceName: "人民银行令〔2026〕第4号", locator: "第八条", sourceType: "外规条款", quote: "涉及关联方产品的托管业务应当开展穿透识别和利益冲突评估。", demoNote: "静态演示引用，基于内置样例数据。" },
    { id: "CIT-POL-003", label: "[2] 《托管业务管理办法》第三条", sourceName: "托管业务管理办法", locator: "第三条", sourceType: "内部制度条款", quote: "托管业务应建立账户、资金、信息和外包环节的持续性内控机制。", demoNote: "静态演示引用，基于内置样例数据。" },
    { id: "CIT-MAP-015", label: "[3] MAP-015 制度映射记录", sourceName: "制度映射记录 MAP-015", locator: "OBL-015 -> IC-016", sourceType: "映射记录", quote: "五信号评分存在冲突，制度版本可能滞后，需人工复核。", demoNote: "静态演示引用，基于内置样例数据。" },
    { id: "CIT-GAP-006", label: "[4] GAP-006：适用范围不足", sourceName: "GAP-006 差距分析记录", locator: "关联方产品", sourceType: "Gap 记录", quote: "现行制度对关联方产品穿透识别、利益冲突评估和证据留存要求不足。", demoNote: "静态演示引用，基于内置样例数据。" }
  ],
  artifacts: [
    { id: "ART-001", name: "监管解读摘要", type: "md", description: "五维监管要求和业务影响摘要" },
    { id: "ART-002", name: "外规-内规映射矩阵", type: "json", description: "静态映射矩阵和待复核项" },
    { id: "ART-003", name: "Gap 分析报告", type: "md", description: "高、中、低风险 Gap 清单" },
    { id: "ART-004", name: "整改建议清单", type: "md", description: "制度、流程、系统、控制点四维整改" },
    { id: "ART-005", name: "制度条款草案", type: "md", description: "AI 辅助生成的制度修订建议" }
  ]
};

const mockSkillDefinitions = {
  "regulatory-identification": "监管识别",
  "regulatory-decomposer": "监管解读",
  "regulatory-mapping": "制度映射",
  "regulation-gap-analysis": "Gap 分析",
  "remediation-implementation": "整改落地"
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers || {})
    }
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.detail || payload.error || "API error");
  return payload;
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function statusClass(status) {
  return String(status || "")
    .replaceAll(" ", "_")
    .replaceAll("/", "_")
    .replaceAll("，", "_")
    .replaceAll("：", "_");
}

function skillName(skillId) {
  return state.skillManifests.find((skill) => skill.id === skillId)?.displayName || skillId;
}

const statusLabels = {
  active: "生效",
  completed: "已完成",
  review_required: "待复核",
  manual_review_required: "需人工复核",
  provisional: "临时草稿",
  blocked: "暂未解锁",
  stale: "结果已过期",
  failed: "执行失败",
  not_started: "尚未开始",
  queued: "排队中",
  running: "运行中",
  cancelled: "已取消",
  needs_revision: "待修订",
  high: "高",
  medium: "中",
  low: "低",
  confirmed: "已确认",
  excluded: "已排除",
  candidate: "候选",
  draft: "草案",
  demo: "演示模式",
  configured: "已配置",
  missing: "未配置",
  full_text: "全文可用",
  metadata_only: "仅元数据",
  catalog_only: "仅目录",
  known_excerpt: "摘录可用",
  official_text_available: "官方原文可用",
  uploaded_pending_parse: "上传待解析",
  "待审批": "待审批",
  "草案": "草案"
};

function labelStatus(status) {
  return statusLabels[status] || status;
}

function loadMockAgentSessions() {
  try {
    return JSON.parse(localStorage.getItem(AGENT_SESSION_STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveMockAgentSessions(sessions) {
  localStorage.setItem(AGENT_SESSION_STORAGE_KEY, JSON.stringify(sessions));
}

function getMockAgentSession(sessionId) {
  return loadMockAgentSessions().find((session) => session.sessionId === sessionId);
}

function upsertMockAgentSession(session) {
  const sessions = loadMockAgentSessions();
  const index = sessions.findIndex((item) => item.sessionId === session.sessionId);
  if (index >= 0) sessions[index] = session;
  else sessions.unshift(session);
  saveMockAgentSessions(sessions);
  return session;
}

function newMockId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
}

function inferAgentTitle(question = "") {
  if (/资产隔离/.test(question)) return "资产隔离整改建议";
  if (/Gap|差距|不足/.test(question)) return "托管制度 Gap 分析";
  if (/最新|新规|扫描/.test(question)) return "最新外规扫描";
  if (/人民银行令|第4号|托管/.test(question)) return "人民银行令影响分析";
  return String(question || "监管智能体会话").slice(0, 18);
}

function createMockAgentSession({ question = "", context = {} } = {}) {
  const now = new Date().toISOString();
  const session = {
    sessionId: newMockId("LOCAL-AGENT"),
    title: inferAgentTitle(question),
    createdAt: now,
    updatedAt: now,
    status: question ? "执行中" : "未开始",
    messages: [],
    context: {
      sourcePage: window.location.pathname,
      regulationId: context.regulationId || "REG-PBOC-2026-004",
      policyId: context.policyId || "",
      taskId: context.taskId || "",
      currentStep: context.currentStep || "监管分析",
      mappingId: context.mappingId || "",
      gapId: context.gapId || ""
    },
    artifacts: [...mockAgentKnowledge.artifacts],
    citations: [...mockAgentKnowledge.citations],
    skillRuns: [],
    answerSections: [],
    lastDiscussedRegulation: "REG-PBOC-2026-004",
    lastDiscussedGap: "",
    lastDiscussedPolicy: context.policyId || ""
  };
  if (question) {
    session.messages.push({
      messageId: newMockId("MSG"),
      role: "user",
      content: question,
      createdAt: now
    });
    appendMockAgentAnswer(session, question);
  }
  return upsertMockAgentSession(session);
}

function mockSkillRunsForQuestion(question) {
  const comprehensive = /影响|分析|内化|制度|托管业务/.test(question);
  const remediation = /整改|起草|条款|修订/.test(question);
  const gap = /Gap|差距|不足|风险/.test(question);
  const mapping = /制度|映射|影响哪些/.test(question);
  const runs = [
    { skillId: "regulatory-identification", summary: "已读取外规：《人民银行令〔2026〕第4号》", count: "1 份外规" },
    { skillId: "regulatory-decomposer", summary: "提取监管意图、关键要求和检查重点", count: "20 条监管义务" }
  ];
  if (comprehensive || mapping || gap || remediation) runs.push({ skillId: "regulatory-mapping", summary: "匹配托管业务制度库并标记低置信度项", count: "5 项内部制度" });
  if (comprehensive || gap || remediation) runs.push({ skillId: "regulation-gap-analysis", summary: "识别制度承接不足和风险优先级", count: "7 项制度差距" });
  if (comprehensive || remediation) runs.push({ skillId: "remediation-implementation", summary: "生成制度、流程、系统、控制点四维整改建议", count: "4 类整改动作" });
  return runs.map((run, index) => ({
    runId: newMockId("RUN"),
    skillId: run.skillId,
    skillName: mockSkillDefinitions[run.skillId],
    status: index === runs.length - 1 && /复核/.test(question) ? "待复核" : "已完成",
    summary: run.summary,
    output: run.count,
    time: new Date(Date.now() + index * 800).toLocaleTimeString("zh-CN", { hour12: false })
  }));
}

function resolveMockReference(session, question) {
  const text = String(question || "");
  if (/第二项|第二点|第2项|第2点/.test(text)) return session.answerSections?.[1] || null;
  if (/它|这个|其中|上述|该/.test(text)) {
    if (session.lastDiscussedGap) return { type: "gap", id: session.lastDiscussedGap, title: session.lastDiscussedGap };
    return session.answerSections?.[0] || null;
  }
  return null;
}

function comprehensiveMockAnswer() {
  return {
    sections: [
      { type: "requirement", id: "asset-isolation", title: "资产隔离要求" },
      { type: "requirement", id: "related-party", title: "关联交易识别要求" },
      { type: "requirement", id: "data-security", title: "数据安全要求" },
      { type: "requirement", id: "remediation-loop", title: "整改闭环要求" }
    ],
    content: `### 结论摘要
基于当前平台已收录的《人民银行令〔2026〕第4号》，该文件对托管业务制度的影响主要集中在资产隔离、关联交易识别、数据安全、内部控制和整改闭环五个方面。现有内部制度已覆盖部分要求，但在适用范围、流程证据、系统校验和控制点留痕方面仍存在待复核差距。

### 监管意图
该文件的核心目标不是单纯新增制度文本，而是要求金融机构将托管业务风险控制落实到可执行、可检查、可追溯的制度、流程、系统和控制点中。

### 关键监管要求
1. 资产隔离要求：从原则性隔离进一步延伸到账户、核算、权限、异常处理和证据留存。
2. 关联交易要求：覆盖关联方产品识别、利益冲突评估、审批披露和持续监测。
3. 数据安全要求：强化最小必要、分级授权、操作留痕和外包数据处理控制。
4. 整改闭环要求：发现问题后需明确责任、期限、验证证据和复核机制。

### 受影响内部制度
- 《托管业务管理办法》
- 《关联交易与利益冲突管理办法》
- 《信息科技与数据安全管理细则》
- 《运营风险与控制点管理办法》
- 《合规审查与制度后评价办法》

### 主要 Gap 与风险优先级
- GAP-006：适用范围不足，高风险，集中在关联方产品穿透识别和利益冲突评估。
- GAP-003：流程留痕不足，中风险，集中在资产隔离操作证据。
- GAP-008：系统控制不完整，中风险，集中在权限校验和操作日志。

### 整改建议
建议从制度、流程、系统、控制点四个维度推进：先补齐制度适用范围和责任主体，再配置流程审批与系统校验，最后形成抽样检查、整改验收和持续复核证据。

### 待人工复核事项
MAP-015、MAP-019 仍建议人工复核。复核完成前，相关 Gap 和整改建议应作为静态演示草稿，不作为正式合规结论。

### 引用依据
[1] 《人民银行令〔2026〕第4号》第八条
[2] 《托管业务管理办法》第三条
[3] MAP-015 制度映射记录
[4] GAP-006 差距分析记录`
  };
}

function impactedPoliciesAnswer(session, question) {
  const ref = resolveMockReference(session, question);
  const target = ref?.title || "上述监管要求";
  return {
    sections: [
      { type: "policy", id: "POL-001", title: "托管业务管理办法" },
      { type: "policy", id: "POL-002", title: "关联交易与利益冲突管理办法" },
      { type: "mapping", id: "MAP-015", title: "MAP-015 待复核映射" }
    ],
    content: `### 结论
${target} 主要影响《托管业务管理办法》《关联交易与利益冲突管理办法》和《运营风险与控制点管理办法》。如果问题中的“第二项”指上一轮的“关联交易识别要求”，则影响最直接的是关联交易识别、利益冲突评估、审批披露和持续监测相关制度。

### 对应制度与条款
- 《托管业务管理办法》：需要补充关联方产品准入、持续监测和证据留存要求。
- 《关联交易与利益冲突管理办法》：需要明确穿透识别范围、冲突评估标准和审批责任。
- 《运营风险与控制点管理办法》：需要把关联交易识别结果纳入日常控制点和抽样复核。

### 待复核映射
MAP-015 的综合置信度偏低，原因是外规强调“穿透识别”和“持续监测”，而候选制度条款更多停留在准入审批，二者覆盖范围不完全一致。

### 建议下一步
先复核 MAP-015，确认是否可承接该监管要求；如确认不足，应将 GAP-006 纳入高优先级整改。`
  };
}

function highestGapAnswer() {
  return {
    sections: [{ type: "gap", id: "GAP-006", title: "GAP-006：适用范围不足" }],
    lastDiscussedGap: "GAP-006",
    content: `### 结论
当前风险最高的 Gap 是 GAP-006：适用范围不足，风险等级为高风险。该 Gap 主要对应关联方产品穿透识别和利益冲突评估要求。

### 为什么是高风险
1. 涉及关联交易和利益冲突，监管检查通常关注穿透识别是否充分。
2. 现有制度对关联方产品的持续监测和证据留存要求不够明确。
3. MAP-015 仍处于待复核状态，后续 Gap 结论和整改动作存在重新计算可能。

### 影响范围
该 Gap 可能影响《托管业务管理办法》《关联交易与利益冲突管理办法》和运营控制点台账。若仅修改制度文字，未同步补齐流程、系统和证据，仍可能被认定为落地不足。

### 建议
优先复核 MAP-015；确认后从制度适用范围、审批流程、系统校验和控制点留痕四个方面制定整改。`
  };
}

function clauseDraftAnswer(session) {
  const gap = session.lastDiscussedGap || "GAP-006";
  return {
    sections: [{ type: "remediation", id: "DRAFT-CLAUSE-001", title: "制度修订条款草案" }],
    content: `### 制度修订条款草案
针对 ${gap}，建议在《关联交易与利益冲突管理办法》或《托管业务管理办法》中新增以下条款：

“托管业务涉及关联方产品、关联交易安排或可能形成利益冲突的业务场景时，业务发起部门应当在准入前开展关联方穿透识别和利益冲突评估，明确关联关系、交易结构、风险缓释措施和持续监测要求。合规管理部门应当对评估结论进行复核，运营管理部门应当留存审批记录、评估材料、系统校验记录和后续监测证据。”

### 配套流程建议
- 在产品准入环节增加关联关系识别字段。
- 对高风险关联方产品设置合规复核门禁。
- 在运营检查中增加抽样复核和证据留存要求。

### 系统和控制点
建议在业务台账中增加“关联方类型”“利益冲突评估结论”“复核人”“复核日期”“后续监测频率”等字段，并形成可导出的审计留痕。

### 使用提示
本内容由 AI 辅助生成，须经法律合规部门审查后使用。`
  };
}

function policyGapAnswer(session) {
  const policyName = session.context.policyId ? "《托管业务管理办法》" : "这项制度";
  return {
    sections: [{ type: "gap", id: "GAP-006", title: "适用范围不足" }],
    lastDiscussedPolicy: session.context.policyId || "POL-001",
    lastDiscussedGap: "GAP-006",
    content: `### 结论
${policyName} 已覆盖托管业务内控的部分基础要求，但仍存在三类不足：适用范围不够细、流程证据不够完整、系统控制点与制度条款衔接不足。

### 主要不足
1. 对关联方产品、外包数据处理和异常交易场景的适用范围描述不够完整。
2. 对审批、复核、抽样检查和整改验证的证据要求不够明确。
3. 系统字段和操作日志要求没有完全落到制度条款中。

### 修订方向
建议优先补充关联方产品穿透识别、利益冲突评估、数据处理留痕和整改验收标准，并把制度条款同步映射到流程节点和系统字段。

### 引用依据
[1] 《人民银行令〔2026〕第4号》第八条
[2] 《托管业务管理办法》第三条
[4] GAP-006：适用范围不足`
  };
}

function defaultMockAnswer(session, question) {
  if (/起草|条款|修订/.test(question)) return clauseDraftAnswer(session);
  if (/风险最高|最高.*Gap|其中.*Gap/.test(question)) return highestGapAnswer();
  if (/哪些制度|影响.*制度|对应.*制度|映射/.test(question)) return impactedPoliciesAnswer(session, question);
  if (/不足|缺口|Gap|差距/.test(question)) return policyGapAnswer(session);
  return comprehensiveMockAnswer();
}

function mockFollowUps(answer) {
  const hasDraft = /制度修订条款草案/.test(answer.content);
  const hasGap = /GAP-006|高风险/.test(answer.content);
  if (hasDraft) return ["生成配套流程清单", "列出系统字段改造点", "生成整改验收标准"];
  if (hasGap) return ["针对它起草制度修订条款", "查看 MAP-015 为什么待复核", "生成整改任务拆解", "下载 Gap 分析摘要"];
  return ["详细解释资产隔离要求", "哪些制度需要优先修订？", "查看高风险 Gap 的整改方案", "生成制度修订条款草案"];
}

function appendMockAgentAnswer(session, question) {
  const answer = defaultMockAnswer(session, question);
  const now = new Date().toISOString();
  session.skillRuns = mockSkillRunsForQuestion(question);
  session.answerSections = answer.sections || [];
  if (answer.lastDiscussedGap) session.lastDiscussedGap = answer.lastDiscussedGap;
  if (answer.lastDiscussedPolicy) session.lastDiscussedPolicy = answer.lastDiscussedPolicy;
  session.messages.push({
    messageId: newMockId("MSG"),
    role: "assistant",
    activeSkill: session.skillRuns.at(-1)?.skillId || "regulatory-decomposer",
    content: answer.content,
    citations: mockAgentKnowledge.citations.map((item) => item.id),
    citationDetails: mockAgentKnowledge.citations,
    followUps: mockFollowUps(answer),
    actions: [
      { label: "查看外规详情", kind: "route", route: "/workspace/regulations/REG-PBOC-2026-004" },
      { label: "打开复核台", kind: "route", route: "/workspace/review" },
      { label: "导出当前回答", kind: "download-session" }
    ],
    createdAt: now
  });
  session.status = /复核|MAP/.test(question) ? "待复核" : "已生成草稿";
  session.updatedAt = now;
  return session;
}

function continueMockAgentSession(sessionId, question) {
  const session = getMockAgentSession(sessionId);
  if (!session || !question.trim()) return null;
  session.messages.push({
    messageId: newMockId("MSG"),
    role: "user",
    content: question.trim(),
    createdAt: new Date().toISOString()
  });
  appendMockAgentAnswer(session, question.trim());
  return upsertMockAgentSession(session);
}

function createAndOpenAgentSession(question, context = {}) {
  const session = createMockAgentSession({ question: question.trim(), context });
  activeSessionId = session.sessionId;
  navigate(`/agent/session/${session.sessionId}`);
  return session;
}

function downloadStaticArtifact(sessionId, artifactId) {
  const session = getMockAgentSession(sessionId);
  const artifact = session?.artifacts.find((item) => item.id === artifactId) || mockAgentKnowledge.artifacts[0];
  const content = `# ${artifact.name}\n\n${STATIC_DEMO_NOTICE}\n\n会话：${session?.title || "监管智能体会话"}\n\n${artifact.description}\n\n生成时间：${new Date().toLocaleString("zh-CN")}\n`;
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${artifact.name}.${artifact.type === "json" ? "json" : "md"}`;
  a.click();
  URL.revokeObjectURL(url);
}

function currentRoute() {
  const path = window.location.pathname;
  const regulation = path.match(/^\/workspace\/regulations\/([^/]+)$/);
  if (regulation) return { view: "regulation-detail", id: decodeURIComponent(regulation[1]) };
  const agent = path.match(/^\/agent\/session\/([^/]+)$/);
  if (agent) return { view: "agent", sessionId: decodeURIComponent(agent[1]) };
  if (path === "/agent") return { view: "agent" };
  const policy = path.match(/^\/workspace\/policies\/([^/]+)$/);
  if (policy) return { view: "policy-detail", id: decodeURIComponent(policy[1]) };
  const task = path.match(/^\/workspace\/internalization\/([^/]+)$/);
  if (task) return { view: "internalization", taskId: decodeURIComponent(task[1]) };
  if (path === "/workspace/regulations") return { view: "regulations" };
  if (path === "/workspace/policies") return { view: "policies" };
  if (path === "/workspace/internalization") return { view: "internalization" };
  if (path === "/workspace/tasks") return { view: "tasks" };
  if (path === "/workspace/review") return { view: "review" };
  if (path === "/workspace/delivery") return { view: "delivery" };
  if (path === "/workspace/due-diligence") return { view: "due" };
  if (path === "/workspace/risk-monitoring") return { view: "risk" };
  if (path === "/workspace/extensions") return { view: "modules" };
  if (path === "/settings/modules") return { view: "modules" };
  if (path === "/settings/skills") return { view: "skills" };
  if (path === "/settings") return { view: "settings" };
  return { view: "home" };
}

function navigate(path) {
  window.history.pushState({}, "", path);
  render();
}

function activeTask(taskId) {
  return state.tasks.find((task) => task.taskId === taskId) || state.tasks.find((task) => task.taskId === state.activeTaskId) || state.tasks[0];
}

function regulationById(id) {
  return state.regulatoryDocuments.find((doc) => doc.documentId === id) || state.regulatoryDocuments[0];
}

function policyById(id) {
  return state.internalPolicies.find((policy) => policy.policyId === id) || state.internalPolicies[0];
}

function regulationClauses(documentId) {
  return (state.regulationClauses || []).filter((clause) => clause.documentId === documentId);
}

function obligationsFor(documentId) {
  return state.regulatoryObligations.filter((item) => item.documentId === documentId);
}

function policyClauses(policyId) {
  return state.internalPolicyClauses.filter((clause) => clause.policyId === policyId);
}

function mappingsForObligation(obligationId) {
  return state.mappingLinks.filter((mapping) => mapping.obligationId === obligationId);
}

function gapById(gapId = selectedGapId) {
  return state.gapItems.find((gap) => gap.gapId === gapId) || state.gapItems[0];
}

function mappingById(mappingId = selectedMappingId) {
  return state.mappingLinks.find((mapping) => mapping.mappingId === mappingId) || state.mappingLinks.find((mapping) => mapping.decision === "manual_review_required") || state.mappingLinks[0];
}

function contextKey(context = {}) {
  return [
    context.activeModule || "home",
    context.taskId || "",
    context.regulationId || "",
    context.policyId || "",
    context.clauseId || "",
    context.mappingId || "",
    context.gapId || ""
  ].join("|");
}

function sessionMatchesContext(session, context = {}) {
  return (
    (session.activeModule || "home") === (context.activeModule || "home") &&
    (!context.taskId || session.taskId === context.taskId) &&
    (!context.regulationId || session.regulationId === context.regulationId) &&
    (!context.policyId || (session.policyIds || []).includes(context.policyId)) &&
    (!context.clauseId || session.clauseId === context.clauseId) &&
    (!context.mappingId || session.mappingId === context.mappingId) &&
    (!context.gapId || session.gapId === context.gapId)
  );
}

function sessionIdForContext(context = {}) {
  const key = contextKey(context);
  const cached = sessionByContext.get(key);
  if (cached && state.agentSessions.some((session) => session.sessionId === cached && session.status !== "stopped")) return cached;
  const matched = state.agentSessions.find((session) => session.status !== "stopped" && sessionMatchesContext(session, context));
  if (matched) {
    sessionByContext.set(key, matched.sessionId);
    return matched.sessionId;
  }
  return null;
}

function messagesForContext(context = {}, limit = 5) {
  const sessionId = sessionIdForContext(context);
  return sessionId ? state.agentMessages.filter((message) => message.sessionId === sessionId).slice(-limit) : [];
}

function moduleIcon(icon) {
  const icons = {
    "file-search": "文",
    "book-open": "制",
    workflow: "流",
    briefcase: "调",
    activity: "监",
    "plus-grid": "+"
  };
  return icons[icon] || "•";
}

function statusPill(status) {
  return `<span class="status-pill ${statusClass(status)}">${esc(labelStatus(status))}</span>`;
}

function renderEvidenceChip(item) {
  const evidenceId = typeof item === "string" ? item : item?.evidenceId;
  if (!evidenceId) return "";
  const label = typeof item === "string" ? item : `${item.sourceLocator || item.section || ""} ${evidenceId}`.trim();
  return `<button class="evidence-chip" data-action="open-evidence" data-evidence-id="${esc(evidenceId)}">${esc(label)}</button>`;
}

function renderMarkdownText(content) {
  const lines = String(content || "").split("\n");
  const html = [];
  let listOpen = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (listOpen) {
        html.push("</ul>");
        listOpen = false;
      }
      continue;
    }
    if (line.startsWith("### ")) {
      if (listOpen) {
        html.push("</ul>");
        listOpen = false;
      }
      html.push(`<h4>${esc(line.slice(4))}</h4>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${esc(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else if (/^\d+[.)、]\s*/.test(line)) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${esc(line.replace(/^\d+[.)、]\s*/, ""))}</li>`);
    } else {
      if (listOpen) {
        html.push("</ul>");
        listOpen = false;
      }
      html.push(`<p>${esc(line)}</p>`);
    }
  }
  if (listOpen) html.push("</ul>");
  return html.join("");
}

function renderMessageAction(action) {
  const attrs = [
    `data-action="agent-action"`,
    `data-kind="${esc(action.kind)}"`,
    action.route ? `data-route="${esc(action.route)}"` : "",
    action.command ? `data-command="${esc(action.command)}"` : "",
    action.prompt ? `data-prompt="${esc(action.prompt)}"` : ""
  ].filter(Boolean).join(" ");
  return `<button class="agent-action-button" ${attrs}>${esc(action.label)}</button>`;
}

function renderCitation(citation, fallback) {
  if (citation?.evidenceId) return renderEvidenceChip({ evidenceId: citation.evidenceId, sourceLocator: citation.label });
  if (typeof fallback === "string" && fallback.startsWith("EV-")) return renderEvidenceChip(fallback);
  return fallback ? `<span>${esc(fallback)}</span>` : "";
}

function renderFollowUp(question, messageId) {
  return `<button data-action="send-follow-up" data-message-id="${esc(messageId)}" data-prompt="${esc(question)}">${esc(question)}</button>`;
}

function renderShell() {
  const route = currentRoute();
  return `
    <div class="product-shell ${darkMode ? "dark" : ""}">
      <header class="product-topbar">
        <button class="brand-button" data-action="go" data-route="/">
          <span class="logo-mark">合</span>
          <span>
            <strong>监管内化智能体</strong>
            <small>外规识别 · 制度映射 · 合规落地</small>
          </span>
        </button>
        <nav class="top-nav" aria-label="主导航">
          ${renderTopNavItem("首页", "/", route.view === "home")}
          ${renderTopNavItem("外规", "/workspace/regulations", route.view === "regulations" || route.view === "regulation-detail")}
          ${renderTopNavItem("内规", "/workspace/policies", route.view === "policies" || route.view === "policy-detail")}
          ${renderTopNavItem("内化", "/workspace/internalization", route.view === "internalization" || route.view === "review" || route.view === "delivery")}
          ${renderTopNavItem("智能体", "/agent", route.view === "agent")}
          ${renderTopNavItem("任务中心", "/workspace/tasks", route.view === "tasks")}
          ${renderTopNavItem("设置", "/settings/skills", route.view === "settings" || route.view === "skills" || route.view === "modules")}
        </nav>
        <div class="top-actions">
          <span class="mode-chip">${state.meta.llmMode === "demo" ? "演示模式" : "模型已配置"}</span>
          <button class="icon-button" title="切换深色模式" data-action="toggle-theme">${darkMode ? "☀" : "◐"}</button>
          <button class="user-button" data-action="go" data-route="/settings">demo</button>
        </div>
      </header>
      <main class="product-main">${renderView(route)}</main>
      ${renderEvidenceDrawer()}
    </div>
  `;
}

function renderTopNavItem(label, route, active) {
  return `<button class="top-nav-item ${active ? "active" : ""}" data-action="go" data-route="${esc(route)}">${esc(label)}</button>`;
}

function renderView(route) {
  const views = {
    home: renderHome,
    agent: () => renderAgentWorkspace(route.sessionId),
    regulations: renderRegulations,
    "regulation-detail": () => renderRegulationDetail(route.id),
    policies: renderPolicies,
    "policy-detail": () => renderPolicyDetail(route.id),
    internalization: () => renderInternalization(route.taskId),
    tasks: renderTasks,
    review: renderReview,
    delivery: renderDelivery,
    due: () => renderScenario("尽职调查", "既有尽职调查能力保留为扩展场景，可继续访问主体画像、资料核验、负面信息和报告生成。"),
    risk: () => renderScenario("风险监测", "既有风险监测能力保留为扩展场景，可继续访问预警、复核、整改跟踪和审计留痕。"),
    modules: renderModulesSettings,
    skills: renderSkills,
    settings: renderSettings
  };
  return (views[route.view] || renderHome)();
}

function renderHome() {
  const extensionModules = [...(state.homeModules || [])]
    .filter((module) => module.enabled !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const modules = [...fixedCoreModules, ...extensionModules];
  return `
    <section class="home-stage">
      <div class="home-copy">
        <div class="center-icon">合</div>
        <h1>开始监管分析</h1>
        <p>输入问题后，将进入监管智能体工作台，由 Agent 完成分析、解读、映射、Gap 判断和整改建议。</p>
      </div>
      <div class="module-grid">
        ${modules.map(renderModuleCard).join("")}
      </div>
      ${renderComposer({
        id: "home",
        context: { activeModule: "home" },
        uploadKind: "regulations",
        prominent: true,
        showMessages: false
      })}
    </section>
  `;
}

function renderModuleCard(module) {
  return `
    <button class="module-card accent-${esc(module.accentType)}" data-action="go" data-route="${esc(module.route)}">
      <span class="module-icon">${esc(moduleIcon(module.icon))}</span>
      <span class="module-body">
        <strong>${esc(module.title)}</strong>
        <span>${esc(module.description)}</span>
        <em>${esc(module.status)}</em>
      </span>
    </button>
  `;
}

function ensureAgentRouteSession(sessionId) {
  const sessions = loadMockAgentSessions();
  if (sessionId) {
    const existing = sessions.find((session) => session.sessionId === sessionId);
    if (existing) return existing;
  }
  if (sessions[0]) {
    if (!sessionId) window.history.replaceState({}, "", `/agent/session/${sessions[0].sessionId}`);
    activeSessionId = sessions[0].sessionId;
    return sessions[0];
  }
  const session = createMockAgentSession({ question: "", context: {} });
  window.history.replaceState({}, "", `/agent/session/${session.sessionId}`);
  activeSessionId = session.sessionId;
  return session;
}

function renderAgentWorkspace(sessionId) {
  const session = ensureAgentRouteSession(sessionId);
  const sessions = loadMockAgentSessions();
  return `
    <section class="agent-workspace">
      <aside class="agent-sidebar">
        <button class="primary full-width" data-action="new-agent-session">新建对话</button>
        <div class="agent-side-section">
          <strong>最近会话</strong>
          <div class="agent-session-list">
            ${sessions.map((item) => `<button class="${item.sessionId === session.sessionId ? "active" : ""}" data-action="open-agent-session" data-session-id="${esc(item.sessionId)}">
              <span>${esc(item.title)}</span>
              <small>${esc(new Date(item.updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }))}</small>
            </button>`).join("") || `<p class="muted">暂无会话</p>`}
          </div>
        </div>
        <div class="agent-side-section">
          <strong>最近任务</strong>
          <button data-action="go" data-route="/workspace/internalization">外规内化任务</button>
          <button data-action="go" data-route="/workspace/review">人工复核</button>
        </div>
      </aside>
      <main class="agent-chat-shell">
        <header class="agent-workspace-head">
          <div>
            <h1>监管智能体工作台</h1>
            <p>${esc(session.title)} · ${STATIC_DEMO_NOTICE}</p>
          </div>
          <div class="head-actions">
            ${statusPill(session.status || "已生成草稿")}
            <button data-action="go" data-route="/">返回首页</button>
            <button data-action="go" data-route="/workspace/internalization">打开任务</button>
            <button data-action="export-agent-session" data-session-id="${esc(session.sessionId)}">导出当前对话</button>
          </div>
        </header>
        <div class="agent-chat-stream">
          ${session.messages.length ? session.messages.map((message) => renderAgentWorkspaceMessage(message)).join("") : `<article class="message assistant"><strong>Agent</strong><div class="message-body"><p>请在底部输入监管问题，我会基于静态演示数据模拟分析、Skill 调用、引用和交付物。</p></div></article>`}
        </div>
        <section class="agent-workspace-composer" data-session-id="${esc(session.sessionId)}">
          <button class="icon-button" title="附件仅作静态演示" data-action="mock-attachment">＋</button>
          <textarea id="agent-workspace-input" rows="2" placeholder="继续追问，例如：其中风险最高的 Gap 是什么？"></textarea>
          <button class="primary" data-action="send-agent-workspace-message" data-session-id="${esc(session.sessionId)}">发送</button>
        </section>
      </main>
      <aside class="agent-inspector">
        <div class="agent-tabs">
          ${[
            ["process", "执行过程"],
            ["citations", "引用依据"],
            ["artifacts", "交付物"],
            ["context", "上下文"]
          ].map(([tab, label]) => `<button class="${selectedAgentTab === tab ? "active" : ""}" data-action="select-agent-tab" data-tab="${tab}">${label}</button>`).join("")}
        </div>
        ${renderAgentInspectorPanel(session)}
      </aside>
    </section>
    ${renderMockCitationDrawer()}
  `;
}

function renderAgentWorkspaceMessage(message) {
  return `
    <article class="message ${esc(message.role)}">
      <strong>${message.role === "user" ? "用户" : "监管智能体"}</strong>
      <div class="message-body">${renderMarkdownText(message.content)}</div>
      ${(message.citationDetails || []).length ? `<div class="citation-row">${message.citationDetails.map((item) => `<button class="evidence-chip" data-action="open-mock-citation" data-citation-id="${esc(item.id)}">${esc(item.label)}</button>`).join("")}</div>` : ""}
      ${(message.actions || []).length ? `<div class="agent-action-row">${message.actions.map(renderMessageAction).join("")}</div>` : ""}
      ${(message.followUps || []).length ? `<div class="follow-up-row">${message.followUps.map((item) => `<button data-action="send-agent-follow-up" data-prompt="${esc(item)}">${esc(item)}</button>`).join("")}</div>` : ""}
    </article>
  `;
}

function renderAgentInspectorPanel(session) {
  if (selectedAgentTab === "citations") {
    return `<div class="agent-inspector-body">
      ${session.citations.map((item) => `<button class="citation-card" data-action="open-mock-citation" data-citation-id="${esc(item.id)}">
        <strong>${esc(item.label)}</strong>
        <span>${esc(item.quote)}</span>
      </button>`).join("")}
    </div>`;
  }
  if (selectedAgentTab === "artifacts") {
    return `<div class="agent-inspector-body">
      ${session.artifacts.map((item) => `<article class="mini-artifact">
        <strong>${esc(item.name)}</strong>
        <span>${esc(item.description)}</span>
        <button data-action="download-static-artifact" data-session-id="${esc(session.sessionId)}" data-artifact-id="${esc(item.id)}">下载演示文件</button>
      </article>`).join("")}
    </div>`;
  }
  if (selectedAgentTab === "context") {
    return `<div class="agent-inspector-body">
      <dl class="meta-list">
        <div><dt>当前外规</dt><dd>${esc(mockAgentKnowledge.regulation.title)}</dd></div>
        <div><dt>当前制度</dt><dd>${esc(session.lastDiscussedPolicy || session.context.policyId || "托管业务管理办法")}</dd></div>
        <div><dt>当前任务</dt><dd>${esc(session.context.taskId || "静态演示任务")}</dd></div>
        <div><dt>当前步骤</dt><dd>${esc(session.context.currentStep || "监管分析")}</dd></div>
        <div><dt>待复核项</dt><dd>MAP-015、MAP-019</dd></div>
      </dl>
    </div>`;
  }
  return `<div class="agent-inspector-body timeline-panel">
    ${session.skillRuns.map((run) => `<div class="event completed">
      <strong>${esc(run.skillName)} · ${esc(run.status)}</strong>
      <span>${esc(run.summary)}</span>
      <small>${esc(run.output)} · ${esc(run.time)}</small>
    </div>`).join("") || `<p class="muted">发送问题后展示模拟 Skill 执行过程。</p>`}
  </div>`;
}

function renderMockCitationDrawer() {
  if (!selectedMockCitation) return "";
  return `
    <div class="drawer-backdrop" data-action="close-mock-citation"></div>
    <aside class="evidence-drawer">
      <div class="agent-head">
        <div>
          <strong>${esc(selectedMockCitation.label)}</strong>
          <span>${esc(selectedMockCitation.sourceType)}</span>
        </div>
        <button class="icon-button" data-action="close-mock-citation">×</button>
      </div>
      <dl class="meta-list">
        <div><dt>来源名称</dt><dd>${esc(selectedMockCitation.sourceName)}</dd></div>
        <div><dt>条款编号</dt><dd>${esc(selectedMockCitation.locator)}</dd></div>
        <div><dt>来源类型</dt><dd>${esc(selectedMockCitation.sourceType)}</dd></div>
        <div><dt>演示说明</dt><dd>${esc(selectedMockCitation.demoNote)}</dd></div>
      </dl>
      <h3>引用原文</h3>
      <blockquote>${esc(selectedMockCitation.quote)}</blockquote>
    </aside>
  `;
}

function renderComposer({ id, context = {}, uploadKind = "regulations", prominent = false, prompts = recommendedQuestions, showMessages = true }) {
  const messages = messagesForContext(context, prominent ? 12 : 10);
  const sessionId = sessionIdForContext(context);
  const session = state.agentSessions.find((item) => item.sessionId === sessionId);
  const isRunning = session?.status === "running";
  return `
    <section class="agent-composer ${prominent ? "prominent" : ""}" data-composer-id="${esc(id)}" data-active-module="${esc(context.activeModule || "")}" data-context-type="${esc(context.contextType || "")}" data-task-id="${esc(context.taskId || "")}" data-regulation-id="${esc(context.regulationId || "")}" data-policy-id="${esc(context.policyId || "")}" data-clause-id="${esc(context.clauseId || "")}" data-mapping-id="${esc(context.mappingId || "")}" data-gap-id="${esc(context.gapId || "")}" data-upload-kind="${esc(uploadKind)}">
      ${state.meta.llmMode === "demo" ? `<div class="agent-mode-note">${STATIC_DEMO_NOTICE}</div>` : ""}
      ${prompts?.length ? `<div class="recommendations">${prompts.map((question) => `<button data-action="use-prompt" data-composer-id="${esc(id)}" data-prompt="${esc(question)}">${esc(question)}</button>`).join("")}</div>` : ""}
      <div class="composer-box">
        <button class="icon-button" title="上传文件" data-action="pick-file" data-composer-id="${esc(id)}">＋</button>
        <input class="hidden-file" type="file" data-composer-id="${esc(id)}" data-upload-kind="${esc(uploadKind)}" accept=".pdf,.docx,.txt,.md,.xlsx">
        <textarea id="composer-${esc(id)}" rows="2" placeholder="请输入监管文件名称、制度名称或需要分析的问题……"></textarea>
        <button class="icon-button" title="清空当前输入" data-action="clear-input" data-composer-id="${esc(id)}">×</button>
        ${isRunning ? `<button class="primary" data-action="stop-generation">停止</button>` : `<button class="primary" data-action="send-message" data-composer-id="${esc(id)}">发送</button>`}
      </div>
      ${showMessages && messages.length ? `<div class="conversation-strip">${messages.map(renderMessage).join("")}</div>` : ""}
    </section>
  `;
}

function renderMessage(message) {
  return `
    <article class="message ${esc(message.role)}">
      <strong>${message.role === "user" ? "用户" : skillName(message.activeSkill || "regulatory-identification")}</strong>
      <div class="message-body">${renderMarkdownText(message.content)}</div>
      ${(message.progress || []).length ? `<ul class="progress-list">${message.progress.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}
      ${(message.citations || []).length ? `<div class="citation-row">${(message.citationDetails || message.citations).map((item, index) => renderCitation(item, message.citations?.[index])).join("")}</div>` : ""}
      ${(message.actions || []).length ? `<div class="agent-action-row">${message.actions.map(renderMessageAction).join("")}</div>` : ""}
      ${(message.followUps || []).length ? `<div class="follow-up-row">${message.followUps.map((item) => renderFollowUp(item, message.messageId)).join("")}</div>` : ""}
    </article>
  `;
}

function renderContextAgentPanel({ id, title = "Context Agent", subtitle = "基于当前页面上下文回答", context = {}, uploadKind = "regulations", tags = [], prompts = [], references = [] }) {
  const collapsed = collapsedAgents.has(id);
  const contextSummary = `AI 助手 · 当前携带 ${context.taskId ? "1 个任务、" : ""}${context.regulationId ? "1 份外规、" : ""}${context.policyId ? "1 份制度、" : ""}${context.gapId ? "1 个 Gap、" : ""}${context.mappingId ? "1 条映射、" : ""}${tags.length || 1} 个上下文标签`;
  if (collapsed) {
    return `<aside class="context-agent collapsed"><button data-action="toggle-agent" data-agent-id="${esc(id)}" title="展开 Agent">${esc(contextSummary.replace(/、$/, ""))}</button></aside>`;
  }
  return `
    <aside class="context-agent" data-agent-id="${esc(id)}">
      <div class="agent-head">
        <div>
          <strong>${esc(title)}</strong>
          <span>${esc(subtitle)}</span>
        </div>
        <button class="icon-button" title="折叠 Agent" data-action="toggle-agent" data-agent-id="${esc(id)}">›</button>
      </div>
      <div class="context-tags">
        ${tags.filter(Boolean).map((tag) => `<span>${esc(labelStatus(tag))}</span>`).join("") || `<span>当前工作区</span>`}
      </div>
      ${references.length ? `<div class="reference-list">${references.slice(0, 4).map((item) => typeof item === "string" && item.startsWith("EV-") ? renderEvidenceChip(item) : `<button data-action="use-prompt" data-composer-id="${esc(id)}" data-prompt="请解释引用：${esc(item)}">${esc(item)}</button>`).join("")}</div>` : ""}
      <div class="agent-dialog">
        <article class="message assistant"><strong>Agent</strong><p>我会携带当前页面上下文进入监管智能体工作台。可以直接问“它影响哪些制度条款”或“下一步怎么整改”。</p></article>
      </div>
      ${renderComposer({ id, context, uploadKind, prompts, showMessages: false })}
    </aside>
  `;
}

function renderEvidenceDrawer() {
  if (!selectedEvidenceId) return "";
  const evidence = evidenceDetail?.evidence;
  return `
    <div class="drawer-backdrop" data-action="close-evidence"></div>
    <aside class="evidence-drawer">
      <div class="agent-head">
        <div>
          <strong>${esc(selectedEvidenceId)}</strong>
          <span>${esc(evidence?.sourceTitle || "正在读取证据")}</span>
        </div>
        <button class="icon-button" title="关闭证据" data-action="close-evidence">×</button>
      </div>
      ${evidence ? `
        <dl class="meta-list">
          <div><dt>来源类型</dt><dd>${esc(evidence.sourceType)}</dd></div>
          <div><dt>来源文件</dt><dd>${esc(evidence.sourceTitle)}</dd></div>
          <div><dt>条款位置</dt><dd>${esc(evidence.section || evidence.sourceLocator || "-")}</dd></div>
          <div><dt>抓取时间</dt><dd>${esc(evidence.capturedAt)}</dd></div>
          <div><dt>完整性</dt><dd>${esc(labelStatus(evidence.contentCompleteness))}</dd></div>
          <div><dt>官方来源</dt><dd>${evidence.isAuthoritative ? "是" : "否"}</dd></div>
          <div><dt>链接状态</dt><dd>${esc(evidence.linkStatus)}</dd></div>
        </dl>
        <h3>原文摘录</h3>
        <blockquote>${esc(evidence.quotedText || evidence.excerpt || "-")}</blockquote>
        ${evidence.sourceUrl ? `<a class="button-link secondary" href="${esc(evidence.sourceUrl)}" target="_blank" rel="noreferrer">打开来源链接</a>` : ""}
        <h3>被引用结论</h3>
        <div class="event-timeline">
          ${(evidenceDetail.usedBy || []).map((item) => `<div class="event running"><strong>${esc(item.entityType)}</strong><span>${esc(item.entityId)}</span></div>`).join("") || `<p class="muted">暂无引用记录。</p>`}
        </div>
      ` : `<p class="muted">证据详情加载中。</p>`}
    </aside>
  `;
}

function renderPageHead(title, subtitle, actions = "") {
  return `
    <div class="page-head">
      <div>
        <h1>${esc(title)}</h1>
        <p>${esc(subtitle)}</p>
      </div>
      <div class="head-actions">${actions}</div>
    </div>
  `;
}

function renderRegulations() {
  const documents = state.regulatoryDocuments.filter((doc) => {
    const haystack = `${doc.title}${doc.documentNumber}${doc.regulator}${doc.businessCategory}${doc.documentType}${doc.summary}`.toLowerCase();
    return !regulationQuery || haystack.includes(regulationQuery.toLowerCase());
  });
  const selected = regulationById(selectedRegulationId);
  const selectedClauses = regulationClauses(selected.documentId);
  const selectedObligations = obligationsFor(selected.documentId);
  const context = { activeModule: "regulations", regulationId: selected.documentId, clauseId: selectedClauses[0]?.clauseId || "" };
  return `
    <section class="workbench-page">
      <div class="workbench-main">
        ${renderPageHead("外规中心", "外部监管文件识别、目录迁移、条款拆解与内化任务入口。", `
          <button data-action="scan-regulations">扫描新规</button>
          <button class="primary" data-action="trigger-upload" data-upload-kind="regulations">上传外规</button>
          <input class="hidden-file page-upload" type="file" data-upload-kind="regulations" accept=".pdf,.docx,.txt,.md">
        `)}
        <section class="filter-bar compact">
          <input aria-label="关键词" data-action="regulation-search" value="${esc(regulationQuery)}" placeholder="搜索名称、文号、监管机构或业务分类">
          <select aria-label="监管机构"><option>全部监管机构</option><option>中国人民银行</option><option>国家金融监督管理总局</option><option>中国证券监督管理委员会</option></select>
          <select aria-label="业务类别"><option>全部业务类别</option><option>托管业务</option><option>资本管理</option><option>消费者保护</option></select>
          <select aria-label="文件完整性"><option>全部完整性</option><option>全文可用</option><option>仅元数据</option><option>仅目录</option></select>
        </section>
        <section class="panel table-panel">
          <div class="table-wrap internal-scroll">
            <table>
              <thead><tr><th>文件名称</th><th>监管机构</th><th>日期</th><th>类型</th><th>业务分类</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                ${documents.map((doc) => `
                  <tr class="${doc.documentId === selected.documentId ? "selected-row" : ""}" data-action="select-regulation" data-regulation-id="${esc(doc.documentId)}">
                    <td><strong>${esc(doc.title)}</strong><span class="cell-sub">${esc(doc.documentNumber || labelStatus(doc.sourceStatus) || "-")}</span></td>
                    <td>${esc(doc.regulator)}</td>
                    <td>${esc(doc.publishDate)}<span class="cell-sub">生效 ${esc(doc.effectiveDate)}</span></td>
                    <td>${esc(doc.documentType)}</td>
                    <td>${esc(doc.businessCategory || "-")}</td>
                    <td>${statusPill(doc.status || doc.sourceStatus || "待识别")}</td>
                    <td class="row-actions">
                      <button data-action="go" data-route="/workspace/regulations/${esc(doc.documentId)}">详情</button>
                      <button data-action="create-task-command" data-command="执行监管识别：${esc(doc.title)}">识别</button>
                    </td>
                  </tr>
                `).join("") || `<tr><td colspan="7">暂无匹配外规。</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
        <section class="panel preview-panel">
          <div class="preview-title">
            <div>
              <h2>${esc(selected.title)}</h2>
              <p>${esc(selected.regulator)} · ${esc(selected.documentNumber || labelStatus(selected.sourceStatus))} · ${esc(labelStatus(selected.contentCompleteness || "待识别"))}</p>
            </div>
            ${statusPill(selected.status || selected.sourceStatus || "待识别")}
          </div>
          <p>${esc(selected.summary || "当前仅保留目录信息，等待导入全文。")}</p>
          <div class="metric-row tight">
            <div><strong>${selectedClauses.length}</strong><span>条款</span></div>
            <div><strong>${selectedObligations.length}</strong><span>监管义务</span></div>
            <div><strong>${selected.sourceEvidence?.length || 0}</strong><span>证据</span></div>
          </div>
          <div class="row-actions">
            <button data-action="go" data-route="/workspace/regulations/${esc(selected.documentId)}">打开详情</button>
            <button data-action="create-task-command" data-command="将 ${esc(selected.title)} 加入监管内化任务">加入任务</button>
            ${selected.sourceUrl?.startsWith("http") ? `<a class="button-link secondary" href="${esc(selected.sourceUrl)}" target="_blank" rel="noreferrer">查看来源</a>` : ""}
          </div>
        </section>
      </div>
      ${renderContextAgentPanel({
        id: `reg-agent-${selected.documentId}`,
        title: "外规 Agent",
        subtitle: "携带选中文件、条款与证据",
        context,
        uploadKind: "regulations",
        tags: [selected.title, selected.regulator, selected.businessCategory, selected.contentCompleteness === "metadata_only" ? "仅目录迁移" : selected.status],
        prompts: [`解读 ${selected.title}`, "它影响哪些内部制度？", "生成制度映射任务", "列出需要人工复核的风险点"],
        references: (selected.sourceEvidence || []).map((ev) => ev.evidenceId)
      })}
    </section>
  `;
}

function renderRegulationDetail(documentId) {
  const doc = regulationById(documentId);
  const clauses = regulationClauses(doc.documentId);
  const obligations = obligationsFor(doc.documentId);
  const mappings = obligations.flatMap((obligation) => mappingsForObligation(obligation.obligationId));
  const gapIds = new Set(obligations.map((obligation) => obligation.obligationId));
  const gaps = state.gapItems.filter((gap) => gapIds.has(gap.obligationId));
  return `
    ${renderPageHead(doc.title, `${doc.regulator} · ${doc.documentNumber || "待识别"} · ${labelStatus(doc.status || doc.sourceStatus)}`, `
      <button data-action="go" data-route="/workspace/regulations">返回列表</button>
      <button class="primary" data-action="create-task-command" data-command="解读 ${esc(doc.title)} 并生成五维监管要求">执行监管解读</button>
    `)}
    <section class="detail-workbench">
      <div class="detail-main">
    <div class="detail-grid">
      <section class="panel detail-panel">
        <h2>基本信息</h2>
        <dl class="meta-list">
          <div><dt>监管机构</dt><dd>${esc(doc.regulator)}</dd></div>
          <div><dt>发布日期</dt><dd>${esc(doc.publishDate)}</dd></div>
          <div><dt>生效日期</dt><dd>${esc(doc.effectiveDate)}</dd></div>
          <div><dt>适用范围</dt><dd>${esc(doc.applicableScope || "-")}</dd></div>
        </dl>
        <h2>原文正文</h2>
        <p>${esc(doc.summary || "已保留原文，等待解析。")}</p>
        ${(doc.sourceEvidence || []).map((ev) => `<blockquote>${esc(ev.sourceLocator)}：${esc(ev.excerpt)} ${renderEvidenceChip(ev)}</blockquote>`).join("")}
      </section>
      <aside class="panel detail-panel">
        <h2>章节目录</h2>
        <div class="list compact">
          ${[...new Set(clauses.map((clause) => clause.chapterTitle))].map((chapter) => `<button>${esc(chapter)} · ${clauses.filter((clause) => clause.chapterTitle === chapter).length} 条</button>`).join("")}
        </div>
        <h2>关联结果</h2>
        <div class="metric-row tight">
          <div><strong>${obligations.length}</strong><span>监管义务</span></div>
          <div><strong>${mappings.length}</strong><span>制度映射</span></div>
          <div><strong>${gaps.length}</strong><span>相关 Gap</span></div>
        </div>
      </aside>
    </div>
    <section class="panel detail-panel">
      <h2>条款列表与监管义务</h2>
      <div class="clause-list">
        ${clauses.map((clause) => {
          const obligation = obligations.find((item) => item.clauseId === clause.clauseId);
          return `<article class="clause-card">
            <strong>${esc(clause.clauseNumber)} · ${esc(clause.title)}</strong>
            <p>${esc(clause.originalText)}</p>
            ${obligation ? `<div class="dimension-grid">
              <span><b>监管意图</b>${esc(obligation.regulatoryIntent.objective)}</span>
              <span><b>监管要求</b>${esc(obligation.action)} ${esc(obligation.object)}</span>
              <span><b>适用对象</b>${esc(obligation.applicableScope.direct.join("、"))}</span>
              <span><b>操作要求</b>${esc(obligation.operatingRequirements[0])}</span>
              <span><b>检查重点</b>${esc(obligation.inspectionFocus[0])}</span>
            </div>` : ""}
          </article>`;
        }).join("")}
      </div>
    </section>
      </div>
      ${renderContextAgentPanel({
        id: `reg-${doc.documentId}`,
        title: "外规详情 Agent",
        subtitle: "携带原文、义务与映射结果",
        context: { activeModule: "regulations", regulationId: doc.documentId, clauseId: clauses[0]?.clauseId || "" },
        uploadKind: "regulations",
        tags: [doc.title, doc.regulator, `${obligations.length} 条义务`, `${gaps.length} 个 Gap`],
        prompts: [`解读 ${doc.title}`, "提炼五维监管要求", "生成映射检查清单", "哪些条款需要整改？"],
        references: (doc.sourceEvidence || []).map((ev) => ev.evidenceId)
      })}
    </section>
  `;
}

function renderPolicies() {
  const policies = state.internalPolicies.filter((policy) => {
    const haystack = `${policy.policyTitle}${policy.policyCode}${policy.responsibleDepartment}${policy.businessDomain}${(policy.tags || []).join("")}`.toLowerCase();
    return !policyQuery || haystack.includes(policyQuery.toLowerCase());
  });
  const selected = policyById(selectedPolicyId);
  const clauses = policyClauses(selected.policyId);
  const clauseIds = new Set(clauses.map((clause) => clause.internalClauseId));
  const mappings = state.mappingLinks.filter((mapping) => clauseIds.has(mapping.internalClauseId));
  const gaps = state.gapItems.filter((gap) => mappings.some((mapping) => mapping.obligationId === gap.obligationId));
  const context = { activeModule: "policies", policyId: selected.policyId };
  return `
    <section class="workbench-page">
      <div class="workbench-main">
        ${renderPageHead("内部制度", "制度库、条款切分、标签与外规映射关系。", `
          <button class="primary" data-action="trigger-upload" data-upload-kind="policies">上传制度</button>
          <input class="hidden-file page-upload" type="file" data-upload-kind="policies" accept=".pdf,.docx,.txt,.md">
        `)}
        <section class="filter-bar compact">
          <input aria-label="制度关键词" data-action="policy-search" value="${esc(policyQuery)}" placeholder="搜索制度名称、编号、责任部门或标签">
          <select><option>全部层级</option><option>基本制度</option><option>管理办法</option><option>操作规程</option></select>
          <select><option>全部业务领域</option><option>托管业务</option><option>数据安全</option><option>合规审查</option></select>
          <select><option>全部状态</option><option>active</option><option>needs_revision</option><option>parsing</option></select>
        </section>
        <section class="panel table-panel">
          <div class="table-wrap internal-scroll">
            <table>
              <thead><tr><th>制度名称</th><th>责任部门</th><th>版本</th><th>生效日期</th><th>标签</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                ${policies.map((policy) => `
                  <tr class="${policy.policyId === selected.policyId ? "selected-row" : ""}" data-action="select-policy" data-policy-id="${esc(policy.policyId)}">
                    <td><strong>${esc(policy.policyTitle)}</strong><span class="cell-sub">${esc(policy.policyCode || policy.policyId)} · ${esc(policy.level || "管理办法")}</span></td>
                    <td>${esc(policy.responsibleDepartment || policy.department)}</td>
                    <td>${esc(policy.policyVersion)}</td>
                    <td>${esc(policy.effectiveDate)}</td>
                    <td>${(policy.tags || []).slice(0, 3).map((tag) => `<span class="inline-tag">${esc(tag)}</span>`).join("")}</td>
                    <td>${statusPill(policy.status)}</td>
                    <td><button data-action="go" data-route="/workspace/policies/${esc(policy.policyId)}">详情</button></td>
                  </tr>
                `).join("") || `<tr><td colspan="7">暂无匹配制度。</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
        <section class="panel preview-panel">
          <div class="preview-title">
            <div>
              <h2>${esc(selected.policyTitle)}</h2>
              <p>${esc(selected.policyCode || selected.policyId)} · ${esc(selected.responsibleDepartment || selected.department)} · v${esc(selected.policyVersion)}</p>
            </div>
            ${statusPill(selected.status)}
          </div>
          <div class="metric-row tight">
            <div><strong>${clauses.length}</strong><span>制度条款</span></div>
            <div><strong>${mappings.length}</strong><span>映射</span></div>
            <div><strong>${gaps.length}</strong><span>Gap</span></div>
          </div>
          <div class="tag-row">${(selected.tags || []).map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
          <div class="row-actions">
            <button data-action="go" data-route="/workspace/policies/${esc(selected.policyId)}">打开详情</button>
            <button data-action="create-task-command" data-command="检查 ${esc(selected.policyTitle)} 对人民银行令〔2026〕第4号的承接情况">覆盖检查</button>
          </div>
        </section>
      </div>
      ${renderContextAgentPanel({
        id: `policy-agent-${selected.policyId}`,
        title: "制度 Agent",
        subtitle: "携带选中制度、条款与映射结果",
        context,
        uploadKind: "policies",
        tags: [selected.policyTitle, selected.responsibleDepartment || selected.department, selected.businessDomain, `${mappings.length} 条映射`],
        prompts: [`检查 ${selected.policyTitle} 的外规覆盖`, "列出相关 Gap", "生成修订建议", "哪些条款需要人工复核？"],
        references: clauses.slice(0, 4).map((clause) => `${clause.clauseNumber} ${clause.clauseTitle}`)
      })}
    </section>
  `;
}

function renderPolicyDetail(policyId) {
  const policy = policyById(policyId);
  const clauses = policyClauses(policy.policyId);
  const clauseIds = new Set(clauses.map((clause) => clause.internalClauseId));
  const mappings = state.mappingLinks.filter((mapping) => clauseIds.has(mapping.internalClauseId));
  const gaps = state.gapItems.filter((gap) => mappings.some((mapping) => mapping.obligationId === gap.obligationId));
  return `
    ${renderPageHead(policy.policyTitle, `${policy.policyCode || policy.policyId} · ${policy.responsibleDepartment || policy.department} · v${policy.policyVersion}`, `
      <button data-action="go" data-route="/workspace/policies">返回列表</button>
      <button class="primary" data-action="create-task-command" data-command="检查 ${esc(policy.policyTitle)} 是否覆盖客户信息保护要求">制度覆盖检查</button>
    `)}
    <section class="detail-workbench">
      <div class="detail-main">
    <div class="detail-grid">
      <section class="panel detail-panel">
        <h2>制度基本信息</h2>
        <dl class="meta-list">
          <div><dt>制度层级</dt><dd>${esc(policy.level || "管理办法")}</dd></div>
          <div><dt>业务领域</dt><dd>${esc(policy.businessDomain || "-")}</dd></div>
          <div><dt>责任部门</dt><dd>${esc(policy.responsibleDepartment || policy.department)}</dd></div>
          <div><dt>状态</dt><dd>${statusPill(policy.status)}</dd></div>
        </dl>
        <h2>制度标签</h2>
        <div class="tag-row">${(policy.tags || []).map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
      </section>
      <aside class="panel detail-panel">
        <h2>关联结果</h2>
        <div class="metric-row tight">
          <div><strong>${clauses.length}</strong><span>制度条款</span></div>
          <div><strong>${mappings.length}</strong><span>相关外规</span></div>
          <div><strong>${gaps.length}</strong><span>Gap 结果</span></div>
        </div>
        <h2>修订记录</h2>
        <p class="muted">当前版本 ${esc(policy.policyVersion)} 已纳入外规变化评估，修订草案需经法律合规部门审查。</p>
      </aside>
    </div>
    <section class="panel detail-panel">
      <h2>章节与条款</h2>
      <div class="clause-list">
        ${clauses.map((clause) => `<article class="clause-card">
          <strong>${esc(clause.clauseNumber)} · ${esc(clause.clauseTitle)}</strong>
          <p>${esc(clause.clauseText)}</p>
          <div class="tag-row">${Object.values(clause.tags || {}).flat().map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
        </article>`).join("")}
      </div>
    </section>
      </div>
      ${renderContextAgentPanel({
        id: `pol-${policy.policyId}`,
        title: "制度详情 Agent",
        subtitle: "携带制度条款、标签与 Gap",
        context: { activeModule: "policies", policyId: policy.policyId },
        uploadKind: "policies",
        tags: [policy.policyTitle, policy.responsibleDepartment || policy.department, `${clauses.length} 条条款`, `${gaps.length} 个 Gap`],
        prompts: [`检查 ${policy.policyTitle}`, "列出承接不足条款", "生成制度修订建议", "关联哪些外规？"],
        references: clauses.slice(0, 4).map((clause) => `${clause.clauseNumber} ${clause.clauseTitle}`)
      })}
    </section>
  `;
}

function renderInternalization(taskId) {
  const task = activeTask(taskId);
  const selectedGap = gapById();
  const selectedMapping = mappingById();
  const pendingMappings = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
  const context = { activeModule: "internalization", contextType: "task", taskId: task.taskId, regulationId: "REG-PBOC-2026-004", mappingId: selectedMapping.mappingId, gapId: selectedGap.gapId };
  return `
    ${renderPageHead("监管内化中心", "同一个 taskId 下串联监管识别、监管解读、制度映射、Gap 分析和整改落地。", `
      <button data-action="run-task" data-task-id="${esc(task.taskId)}">一键运行完整五步流程</button>
      <button class="primary" data-action="generate-artifacts" data-task-id="${esc(task.taskId)}">下载报告</button>
    `)}
    <section class="workbench-page internalization-workbench">
      <div class="workbench-main">
        <section class="task-summary panel">
          <div>
            <h2>${esc(task.name)}</h2>
            <p>${esc(task.goal)}</p>
          </div>
          <dl class="meta-list horizontal">
            <div><dt>taskId</dt><dd>${esc(task.taskId)}</dd></div>
            <div><dt>模式</dt><dd>${esc(task.runMode === "draft" ? "草稿模式" : "严格模式")}</dd></div>
            <div><dt>当前步骤</dt><dd>${esc(skillName(task.currentStep))}</dd></div>
            <div><dt>总体进度</dt><dd>${esc(task.progress)}%</dd></div>
            <div><dt>状态</dt><dd>${statusPill(task.status)}</dd></div>
            <div><dt>负责人</dt><dd>合规经理</dd></div>
            <div><dt>最近更新</dt><dd>${esc(task.updatedAt)}</dd></div>
          </dl>
          <div class="progress"><span style="width:${Math.min(task.progress, 100)}%"></span></div>
          <details class="progress-explain">
            <summary>进度说明</summary>
            <div class="progress-breakdown">
              ${(task.progressBreakdown || []).map((item) => `<div><strong>${esc(skillName(item.skill))}</strong><span>${esc(labelStatus(item.status))} · 权重 ${esc(item.weight)}% · 折算 ${esc(item.factor)}% · 贡献 ${esc(item.contribution)}%</span></div>`).join("")}
            </div>
          </details>
          ${task.blockingReason ? `<p class="warning-line">${esc(task.blockingReason)}</p>` : ""}
        </section>
        ${renderStepNav(task)}
        <div class="workbench-columns">
          <section class="panel detail-panel">
            <h2>待复核映射</h2>
            <div class="review-map-list">
              ${["MAP-005", "MAP-006", "MAP-010", "MAP-015", "MAP-019"].map((mappingId) => {
                const mapping = state.mappingLinks.find((item) => item.mappingId === mappingId);
                const obligation = state.regulatoryObligations.find((item) => item.obligationId === mapping?.obligationId);
                const clause = state.internalPolicyClauses.find((item) => item.internalClauseId === mapping?.internalClauseId);
                return mapping ? `<button class="${mapping.mappingId === selectedMapping.mappingId ? "active" : ""}" data-action="select-mapping" data-mapping-id="${esc(mapping.mappingId)}">
                  <strong>${esc(mapping.mappingId)} · ${esc(mapping.confidence)}</strong>
                  <span>${esc(obligation?.clauseNumber)} -> ${esc(clause?.policyTitle || "无候选")}</span>
              ${statusPill(mapping.decision)}
              <span>${(mapping.evidence || []).map(renderEvidenceChip).join("")}</span>
                </button>` : "";
              }).join("")}
            </div>
            <div class="detail-block mapping-detail">
              <strong>${esc(selectedMapping.mappingId)} · ${esc(selectedMapping.decision)}</strong>
              <p>${esc(selectedMapping.decisionReason)}</p>
              <div class="row-actions">
                <button data-action="review-mapping" data-mapping-id="${esc(selectedMapping.mappingId)}" data-decision="confirmed">确认映射</button>
                <button data-action="review-mapping" data-mapping-id="${esc(selectedMapping.mappingId)}" data-decision="excluded">排除候选</button>
              </div>
            </div>
          </section>
          <section class="panel detail-panel">
            <h2>Gap 与整改</h2>
            <div class="gap-picker compact">
              ${state.gapItems.slice(0, 8).map((gap) => `<button class="${gap.gapId === selectedGap.gapId ? "active" : ""}" data-action="select-gap" data-gap-id="${esc(gap.gapId)}">${esc(gap.gapId)}<span>${esc(gap.satisfaction)} · ${esc(gap.riskLevel)}</span></button>`).join("")}
            </div>
            <div class="detail-block">
              <strong>${esc(selectedGap.gapId)} · ${esc(selectedGap.gapType)}</strong>
              <p>${esc(selectedGap.decisionReason)}</p>
              <p><b>建议措施：</b>${esc(selectedGap.remediationSuggestion)}</p>
            </div>
          </section>
        </div>
        <section class="panel detail-panel">
          <div class="section-title-row">
            <h2>结果预览</h2>
            <span class="muted">${pendingMappings.length} 条映射待复核，复核后继续 Gap 与整改落地。</span>
          </div>
          ${renderFiveDimensionPreview()}
          ${renderMappingPreview()}
        </section>
        <section class="panel detail-panel">
          <details class="dev-tools">
            <summary>开发工具</summary>
            <button data-action="simulate-failure" data-task-id="${esc(task.taskId)}">模拟映射步骤失败</button>
          </details>
        </section>
      </div>
      ${renderContextAgentPanel({
      id: `task-${task.taskId}`,
        title: "任务 Agent",
        subtitle: "携带任务、复核映射与 Gap",
        context,
        uploadKind: "regulations",
        tags: [task.taskId, task.status, skillName(task.currentStep), selectedGap.gapId],
        prompts: ["解释当前阻塞原因", `复核 ${selectedMapping.mappingId}`, `分析 ${selectedGap.gapId}`, "生成下一步整改动作"],
        references: [selectedMapping.mappingId, selectedGap.gapId, "人民银行令〔2026〕第4号"]
      })}
    </section>
  `;
}

function renderStepNav(task) {
  return `
    <nav class="step-nav" aria-label="监管内化五步流程">
      ${stepOrder.map((skillId, index) => {
        const step = task.steps.find((item) => item.skill === skillId) || { status: "not_started" };
        return `<button data-action="run-step" data-task-id="${esc(task.taskId)}" data-step-id="${esc(skillId)}">
          <span>${String(index + 1).padStart(2, "0")}</span>
          <strong>${esc(skillName(skillId))}</strong>
          ${statusPill(step.status)}
        </button>`;
      }).join("")}
    </nav>
  `;
}

function renderFiveDimensionPreview() {
  const obligation = state.regulatoryObligations[5] || state.regulatoryObligations[0];
  return `
    <div class="five-dimensions">
      <div><b>监管意图</b><span>${esc(obligation.regulatoryIntent.objective)}</span></div>
      <div><b>监管要求</b><span>${esc(obligation.clauseNumber)} ${esc(obligation.action)}${esc(obligation.object)}</span></div>
      <div><b>适用对象</b><span>${esc(obligation.applicableScope.direct.join("、"))}</span></div>
      <div><b>操作要求</b><span>${esc(obligation.operatingRequirements.join("；"))}</span></div>
      <div><b>检查重点</b><span>${esc(obligation.inspectionFocus.join("；"))}</span></div>
    </div>
  `;
}

function renderMappingPreview() {
  return `
    <div class="table-wrap compact-table">
      <table>
        <thead><tr><th>外规条款</th><th>内部制度</th><th>相似度</th><th>置信度</th><th>审核状态</th></tr></thead>
        <tbody>
          ${state.mappingLinks.slice(0, 6).map((mapping) => {
            const obligation = state.regulatoryObligations.find((item) => item.obligationId === mapping.obligationId);
            const clause = state.internalPolicyClauses.find((item) => item.internalClauseId === mapping.internalClauseId);
            return `<tr><td>${esc(obligation?.clauseNumber)} ${esc(obligation?.object)}</td><td>${esc(clause?.policyTitle)} ${esc(clause?.clauseNumber)}</td><td>${esc(mapping.scores.finalScore)}</td><td>${esc(mapping.confidence)}</td><td>${statusPill(mapping.decision)}</td></tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderTasks() {
  const tasks = state.tasks.filter((task) => {
    const matchText = `${task.taskId}${task.name}${task.goal}${task.status}${task.currentStep}`.toLowerCase().includes(taskQuery.toLowerCase());
    const matchStatus = taskStatusFilter === "all" || task.status === taskStatusFilter;
    return matchText && matchStatus;
  });
  return `
    ${renderPageHead("任务中心", "查看监管内化任务、失败重试、交付物和人工复核状态。")}
    <section class="panel new-task-form">
      <input id="new-task-command" placeholder="输入任务目标，例如：分析人民银行令〔2026〕第4号并完成制度映射">
      <select id="new-task-mode" aria-label="执行模式"><option value="strict">严格模式</option><option value="draft">草稿模式</option></select>
      <select id="new-task-scope" aria-label="制度范围"><option value="托管业务制度库">托管业务制度库</option><option value="全部制度">全部制度</option></select>
      <input id="new-task-owner" placeholder="负责人" value="合规经理">
      <label class="inline-check"><input id="new-task-report" type="checkbox"> 自动生成报告</label>
      <button class="primary" data-action="create-task-from-form">新建任务</button>
    </section>
    <section class="filter-bar task-filters">
      <input aria-label="任务关键词" data-action="task-search" value="${esc(taskQuery)}" placeholder="搜索 taskId、名称、状态或当前步骤">
      <select data-action="task-status-filter" aria-label="任务状态">
        ${["all", "queued", "running", "review_required", "provisional", "blocked", "stale", "failed", "completed", "cancelled"].map((status) => `<option value="${esc(status)}" ${taskStatusFilter === status ? "selected" : ""}>${status === "all" ? "全部状态" : labelStatus(status)}</option>`).join("")}
      </select>
    </section>
    <section class="panel table-panel">
      <div class="table-wrap internal-scroll">
        <table>
          <thead><tr><th>任务</th><th>外规/制度范围</th><th>模式</th><th>状态</th><th>当前步骤</th><th>进度</th><th>待复核</th><th>负责人</th><th>更新时间</th><th>操作</th></tr></thead>
          <tbody>
            ${tasks.map((task) => `<tr>
              <td><strong>${esc(task.name)}</strong><span class="cell-sub">${esc(task.taskId)} · ${esc(task.goal)}</span></td>
              <td>${esc(regulationById(task.targetDocumentId || "REG-PBOC-2026-004")?.title || "-")}<span class="cell-sub">${esc(task.policyScope || "托管业务制度库")}</span></td>
              <td>${esc(task.runMode === "draft" ? "草稿模式" : "严格模式")}</td>
              <td>${statusPill(task.status)}</td>
              <td>${esc(skillName(task.currentStep))}</td>
              <td><div class="progress mini"><span style="width:${Math.min(task.progress, 100)}%"></span></div><span class="cell-sub">${esc(task.progress)}%</span></td>
              <td>${esc(state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required").length)}</td>
              <td>${esc(task.owner || "合规经理")}</td>
              <td>${esc(task.updatedAt)}</td>
              <td class="row-actions">
                <button data-action="go" data-route="/workspace/internalization/${esc(task.taskId)}">查看</button>
                <button data-action="run-task" data-task-id="${esc(task.taskId)}">运行</button>
              </td>
            </tr>`).join("") || `<tr><td colspan="10">暂无匹配任务。</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderReview() {
  const pendingMappings = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required");
  const highRiskGaps = state.gapItems.filter((gap) => gap.reviewStatus === "high_risk_review_required");
  const selectedMapping = mappingById();
  const selectedObligation = state.regulatoryObligations.find((item) => item.obligationId === selectedMapping.obligationId);
  const selectedClause = state.internalPolicyClauses.find((item) => item.internalClauseId === selectedMapping.internalClauseId);
  return `
    ${renderPageHead("人工复核", "低置信度映射、高风险 Gap、AI 起草制度条款和人工修改均在此留痕。", `<button class="primary" data-action="bulk-approve">批量确认映射</button>`)}
    <div class="review-workbench">
      <section class="panel detail-panel">
        <h2>映射复核队列</h2>
        ${pendingMappings.map((mapping) => `<article class="review-item">
          <button class="text-button" data-action="select-mapping" data-mapping-id="${esc(mapping.mappingId)}"><strong>${esc(mapping.mappingId)} · ${esc(mapping.confidence)}</strong></button>
          <p>${esc(mapping.decisionReason)}</p>
          <button data-action="review-mapping" data-mapping-id="${esc(mapping.mappingId)}" data-decision="confirmed">确认</button>
          <button data-action="review-mapping" data-mapping-id="${esc(mapping.mappingId)}" data-decision="excluded">排除</button>
        </article>`).join("") || `<p class="muted">暂无低置信度映射待复核。</p>`}
      </section>
      <section class="panel detail-panel">
        <h2>外规与五维义务</h2>
        <div class="detail-block">
          <strong>${esc(selectedObligation?.clauseNumber)} · ${esc(selectedObligation?.object)}</strong>
          <p>${esc(selectedObligation?.originalText || "-")}</p>
          <div class="five-dimensions single">
            <div><b>监管意图</b><span>${esc(selectedObligation?.regulatoryIntent?.objective || "-")}</span></div>
            <div><b>操作要求</b><span>${esc((selectedObligation?.operatingRequirements || []).join("；"))}</span></div>
            <div><b>检查重点</b><span>${esc((selectedObligation?.inspectionFocus || []).join("；"))}</span></div>
          </div>
        </div>
        <h2>候选内部制度</h2>
        <div class="detail-block">
          <strong>${esc(selectedClause?.policyTitle || "无候选")} ${esc(selectedClause?.clauseNumber || "")}</strong>
          <p>${esc(selectedClause?.clauseText || "-")}</p>
          <div class="tag-row">${Object.values(selectedClause?.tags || {}).flat().slice(0, 8).map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
        </div>
      </section>
      <aside class="panel detail-panel">
        <h2>评分与审核</h2>
        <div class="detail-block">
          <strong>${esc(selectedMapping.mappingId)} · ${esc(labelStatus(selectedMapping.decision))}</strong>
          <p>${esc(selectedMapping.decisionReason)}</p>
          ${["bm25", "embedding", "keywordJaccard", "cosoAlignment", "penaltyBoost", "finalScore"].map((key) => `<div class="signal"><span>${esc(key)}</span><span class="bar"><span style="width:${Math.round(Number(selectedMapping.scores?.[key] || 0) * 100)}%"></span></span><strong>${esc(selectedMapping.scores?.[key] || 0)}</strong></div>`).join("")}
          <p><b>综合置信度：</b>${esc(labelStatus(selectedMapping.confidence))}</p>
        </div>
        <textarea class="wide-input" id="review-comment" rows="3" placeholder="填写审核意见，可说明确认或排除原因"></textarea>
        <div class="row-actions">
          <button data-action="review-mapping" data-mapping-id="${esc(selectedMapping.mappingId)}" data-decision="confirmed">确认当前映射</button>
          <button data-action="review-mapping" data-mapping-id="${esc(selectedMapping.mappingId)}" data-decision="excluded">排除当前候选</button>
          <button data-action="update-mapping" data-mapping-id="${esc(selectedMapping.mappingId)}">暂缓处理</button>
        </div>
        <h2>高风险 Gap</h2>
        ${highRiskGaps.slice(0, 8).map((gap) => `<article class="review-item">
          <strong>${esc(gap.gapId)} · ${esc(gap.riskLevel)}风险</strong>
          <p>${esc(gap.decisionReason)}</p>
        </article>`).join("")}
      </aside>
    </div>
  `;
}

function renderDelivery() {
  const task = activeTask(state.activeTaskId);
  const pending = state.mappingLinks.filter((mapping) => mapping.decision === "manual_review_required").length;
  const formalBlocked = task?.runMode !== "draft" && (pending > 0 || task?.status !== "completed");
  return `
    ${renderPageHead("交付成果", "集中下载映射矩阵、Gap 报告、整改方案、证据索引和审计日志。", `<button class="primary" ${formalBlocked ? "disabled" : ""} data-action="generate-artifacts" data-task-id="${esc(state.activeTaskId)}">生成正式交付包</button>${task?.runMode === "draft" ? `<button data-action="generate-draft-artifacts" data-task-id="${esc(state.activeTaskId)}">生成草稿报告</button>` : ""}`)}
    ${formalBlocked ? `<section class="warning-line">正式报告生成条件未满足：${pending ? `${pending} 条映射待复核；` : ""}${task?.status !== "completed" ? `任务状态为 ${labelStatus(task?.status)}` : ""}</section>` : ""}
    <section class="card-grid">
      ${(state.artifacts.length ? state.artifacts : []).map((artifact) => `<article class="artifact-card">
        <h2>${esc(artifact.fileName)}</h2>
        <p>${esc(artifact.reportType === "draft" ? "草稿报告" : "正式报告")} · ${esc(artifact.type)} · ${esc(artifact.version)} · ${esc(artifact.qualityStatus)}</p>
        ${artifact.watermark ? `<p class="disclaimer">${esc(artifact.watermark)}</p>` : ""}
        <a class="button-link" href="${esc(artifact.url)}">下载</a>
      </article>`).join("") || `<article class="artifact-card"><h2>暂无交付物</h2><p>满足生成条件后会创建真实文件；当前不提供空下载。</p></article>`}
    </section>
  `;
}

function renderSkills() {
  const filtered = state.skillManifests
    .filter((skill) => !skillQuery || `${skill.displayName}${skill.id}${skill.description}`.toLowerCase().includes(skillQuery.toLowerCase()))
    .sort((a, b) => a.order - b.order);
  const skill = state.skillManifests.find((item) => item.id === selectedSkillId) || filtered[0] || state.skillManifests[0];
  const recentSteps = state.tasks.flatMap((task) => (task.steps || []).filter((step) => step.skill === skill.id).map((step) => ({ ...step, taskId: task.taskId }))).slice(0, 5);
  return `
    ${renderPageHead("技能管理", "已安装的技能文件（SKILL.md）。启用后，Agent 会在合适任务中自动加载对应技能说明与执行规则。", `<button data-action="refresh">刷新</button>`)}
    <div class="workspace-grid">
      <section class="panel detail-panel">
        <input class="wide-input" value="${esc(skillQuery)}" data-action="skill-search" placeholder="按名称、ID 或描述筛选 Skill…">
        <div class="skill-list">
          ${filtered.map((item) => `<article class="skill-row ${item.id === skill.id ? "active" : ""}">
            <button data-action="select-skill" data-skill-id="${esc(item.id)}">
              <strong>${esc(item.displayName)}</strong>
              <span>${esc(item.id)}</span>
              <small>${esc(item.description)}</small>
            </button>
            <div class="skill-toggle">
              ${statusPill(item.enabled ? "已启用" : "已停用")}
              <button class="toggle ${item.enabled ? "on" : ""}" data-action="toggle-skill" data-skill-id="${esc(item.id)}" data-enabled="${item.enabled ? "false" : "true"}">${item.enabled ? "停用" : "启用"}</button>
            </div>
          </article>`).join("")}
        </div>
      </section>
      <aside class="panel detail-panel">
        <h2>${esc(skill.displayName)}</h2>
        <p>${esc(skill.description)}</p>
        <dl class="meta-list">
          <div><dt>类型</dt><dd>${esc(skill.type)}</dd></div>
          <div><dt>版本</dt><dd>${esc(skill.version)}</dd></div>
          <div><dt>执行器</dt><dd>${esc(skill.executor?.type)}</dd></div>
          <div><dt>超时</dt><dd>${esc(skill.timeout)} 秒</dd></div>
          <div><dt>目录</dt><dd>${esc(skill.skillDirectory)}</dd></div>
        </dl>
        <h3>触发词</h3>
        <div class="tag-row">${(skill.triggers || []).map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
        <h3>输入 / 输出</h3>
        <dl class="meta-list">
          <div><dt>输入</dt><dd>${esc(Array.isArray(skill.acceptedInputs) ? skill.acceptedInputs.join("、") : skill.acceptedInputs || "按任务上下文")}</dd></div>
          <div><dt>输出</dt><dd>${esc(Array.isArray(skill.outputSchema) ? skill.outputSchema.join("、") : skill.outputSchema || "结构化结果")}</dd></div>
          <div><dt>路由状态</dt><dd>${skill.enabled ? "可被 Agent 自动选择" : "已停用，Agent 将回退到其他可用技能"}</dd></div>
        </dl>
        <h3>前置条件</h3>
        <ul>${(skill.prerequisites || []).map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
        <h3>最近运行</h3>
        <div class="event-timeline">
          ${recentSteps.map((step) => `<div class="event ${statusClass(step.status)}"><strong>${esc(step.taskId)} · ${esc(step.name)}</strong><span>${esc(step.status)} · 输出 ${esc((step.outputs || []).join("、") || "待生成")}</span></div>`).join("") || `<p class="muted">暂无运行记录。</p>`}
        </div>
      </aside>
    </div>
  `;
}

function renderSettings() {
  return `
    ${renderPageHead("设置", "统一管理模型、阈值、Skill、数据环境和演示模式。", `<button data-action="go" data-route="/settings/modules">模块配置</button><button data-action="go" data-route="/settings/skills">技能管理</button>`)}
    <div class="workspace-grid">
      <section class="panel detail-panel">
        <h2>模型配置</h2>
        <p>${state.meta.llmMode === "demo" ? "当前为演示回答模式，回答基于平台内置数据生成，未连接正式大模型服务。" : "正式模型已配置，Agent 会将系统提示词、历史消息、检索上下文和 Skill 结果提交给模型。"}</p>
        <dl class="meta-list">
          <div><dt>Provider</dt><dd>${esc(state.meta.llmProvider || "demo")}</dd></div>
          <div><dt>模型</dt><dd>${esc(state.meta.llmModel || "demo-regulatory-agent")}</dd></div>
          <div><dt>密钥状态</dt><dd>${state.meta.llmApiKeyConfigured ? "已配置" : "未配置"}</dd></div>
          <div><dt>服务地址</dt><dd>${state.meta.llmBaseUrlConfigured ? "已配置" : "使用默认或未配置"}</dd></div>
          <div><dt>最近测试</dt><dd>${esc(state.meta.llmHealth?.checkedAt || "尚未测试")}</dd></div>
          <div><dt>响应状态</dt><dd>${esc(labelStatus(state.meta.llmHealth?.status || state.meta.llmMode || "demo"))}</dd></div>
        </dl>
        <button data-action="test-llm-provider">测试连接</button>
      </section>
      <aside class="panel detail-panel">
        <h2>映射阈值</h2>
        ${Object.entries(state.thresholds).map(([key, value]) => `<div class="signal"><span>${esc(key)}</span><span class="bar"><span style="width:${Math.round(value * 100)}%"></span></span><strong>${esc(value)}</strong></div>`).join("")}
      </aside>
    </div>
  `;
}

function renderScenario(title, subtitle) {
  const samples = title === "尽职调查" ? state.dueDiligenceSamples || [] : title === "风险监测" ? state.riskMonitoringSamples || [] : [];
  return `
    ${renderPageHead(title, subtitle, `<button data-action="create-task-command" data-command="${esc(title)} 场景分析">创建场景任务</button>`)}
    <section class="workbench-page">
      <div class="workbench-main">
        <section class="panel detail-panel">
          <div class="metric-row">
            <div><strong>保留</strong><span>原有功能</span></div>
            <div><strong>共用</strong><span>Agent 上下文</span></div>
            <div><strong>可复核</strong><span>人工门禁</span></div>
            <div><strong>可交付</strong><span>报告生成</span></div>
          </div>
        </section>
        <section class="panel detail-panel">
          <h2>样例记录</h2>
          <div class="event-timeline">
            ${samples.map((sample) => `<div class="event running"><strong>${esc(sample.name || sample.title || sample.id)}</strong><span>${esc(sample.summary || sample.description || "旧 Demo 样例能力已保留。")}</span></div>`).join("") || `<p class="muted">当前场景沿用旧 Demo 能力入口，等待接入更多业务样例。</p>`}
          </div>
        </section>
      </div>
      ${renderContextAgentPanel({
        id: `${title}-agent`,
        title: `${title} Agent`,
        subtitle: "携带扩展业务场景上下文",
        context: { activeModule: title === "尽职调查" ? "due-diligence" : "risk-monitoring" },
        tags: [title, "旧 Demo 能力保留", "可创建任务"],
        prompts: [`创建${title}任务`, "列出需要补充的资料", "生成复核清单"]
      })}
    </section>
  `;
}

function renderModulesSettings() {
  return `
    ${renderPageHead("模块配置", "首页能力卡片由这里的模块配置生成；启用后可在首页与顶部工作台中进入对应业务场景。", `<button data-action="go" data-route="/">返回首页</button>`)}
    <section class="panel table-panel">
      <div class="table-wrap">
        <table>
          <thead><tr><th>模块</th><th>路由</th><th>排序</th><th>状态</th><th>说明</th><th>操作</th></tr></thead>
          <tbody>
            ${(state.homeModules || []).map((module) => `<tr>
              <td><strong>${esc(module.title)}</strong><span class="cell-sub">${esc(module.id)}</span></td>
              <td>${esc(module.route)}</td>
              <td>${esc(module.sortOrder)}</td>
              <td>${statusPill(module.enabled === false ? "已停用" : module.status)}</td>
              <td>${esc(module.description)}</td>
              <td><button data-action="go" data-route="${esc(module.route)}">打开</button></td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

async function refresh() {
  state = await api("/api/snapshot");
  if (!activeSessionId && state.agentSessions?.[0]) activeSessionId = state.agentSessions[0].sessionId;
  for (const session of state.agentSessions || []) {
    sessionByContext.set(contextKey({
      activeModule: session.activeModule,
      taskId: session.taskId,
      regulationId: session.regulationId,
      policyId: session.policyIds?.[0],
      clauseId: session.clauseId,
      mappingId: session.mappingId,
      gapId: session.gapId
    }), session.sessionId);
  }
  render();
}

function render() {
  document.body.classList.toggle("dark", darkMode);
  app.innerHTML = renderShell();
}

function composerContext(composer) {
  return {
    activeModule: composer.dataset.activeModule || "home",
    contextType: composer.dataset.contextType || undefined,
    taskId: composer.dataset.taskId || undefined,
    regulationId: composer.dataset.regulationId || undefined,
    policyId: composer.dataset.policyId || undefined,
    clauseId: composer.dataset.clauseId || undefined,
    mappingId: composer.dataset.mappingId || undefined,
    gapId: composer.dataset.gapId || undefined
  };
}

async function ensureSession(context) {
  const existing = sessionIdForContext(context);
  if (existing) {
    activeSessionId = existing;
    return existing;
  }
  const created = await api("/api/agent/sessions", {
    method: "POST",
    body: JSON.stringify(context)
  });
  activeSessionId = created.session.sessionId;
  sessionByContext.set(contextKey(context), activeSessionId);
  return activeSessionId;
}

async function sendComposerMessage(composerId) {
  const composer = document.querySelector(`[data-composer-id="${CSS.escape(composerId)}"].agent-composer`);
  const textarea = document.querySelector(`#composer-${CSS.escape(composerId)}`);
  if (!composer || !textarea || !textarea.value.trim()) return;
  const context = composerContext(composer);
  const question = textarea.value.trim();
  textarea.value = "";
  if (currentRoute().view === "agent") {
    const sessionId = composer.closest(".agent-workspace-composer")?.dataset.sessionId || currentRoute().sessionId;
    continueMockAgentSession(sessionId, question);
    render();
    return;
  }
  createAndOpenAgentSession(question, context);
}

async function uploadFile(input) {
  const file = input.files?.[0];
  if (!file) return;
  const uploadKind = input.dataset.uploadKind || "regulations";
  const text = /\.(txt|md|json|csv)$/i.test(file.name) || file.type.startsWith("text/") ? await file.text() : "";
  const endpoint = uploadKind === "policies" ? "/api/policies/upload" : "/api/regulations/upload";
  await api(endpoint, {
    method: "POST",
    body: JSON.stringify({
      fileName: file.name,
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      content: text
    })
  });
  input.value = "";
  await refresh();
  navigate(uploadKind === "policies" ? "/workspace/policies" : "/workspace/regulations");
}

async function createTaskFromCommand(command) {
  const result = await api("/api/internalization/tasks", {
    method: "POST",
    body: JSON.stringify({ command })
  });
  await refresh();
  navigate(`/workspace/internalization/${result.task.taskId}`);
}

async function handleAction(target) {
  const action = target.dataset.action;
  if (!action) return;
  if (action === "go") {
    navigate(target.dataset.route || "/");
    return;
  }
  if (action === "agent-action") {
    const kind = target.dataset.kind;
    if (kind === "route") {
      navigate(target.dataset.route || "/");
      return;
    }
    if (kind === "download-session") {
      const sessionId = currentRoute().sessionId || activeSessionId;
      downloadStaticArtifact(sessionId, "ART-001");
      return;
    }
    if (kind === "create-task") {
      await createTaskFromCommand(target.dataset.command || "执行监管内化任务");
      return;
    }
    if (kind === "send-prompt") {
      const composer = target.closest(".agent-composer, .context-agent, .home-stage")?.querySelector(".agent-composer textarea") || document.querySelector(".agent-composer textarea");
      if (composer) {
        composer.value = target.dataset.prompt || "";
        composer.focus();
      }
      return;
    }
    if (kind === "clear-input") {
      const composer = target.closest(".agent-composer, .context-agent, .home-stage")?.querySelector(".agent-composer textarea") || document.querySelector(".agent-composer textarea");
      if (composer) composer.value = "";
      return;
    }
  }
  if (action === "toggle-theme") {
    darkMode = !darkMode;
    render();
    return;
  }
  if (action === "toggle-agent") {
    const agentId = target.dataset.agentId;
    if (collapsedAgents.has(agentId)) collapsedAgents.delete(agentId);
    else collapsedAgents.add(agentId);
    render();
    return;
  }
  if (action === "open-evidence") {
    selectedEvidenceId = target.dataset.evidenceId;
    evidenceDetail = null;
    render();
    evidenceDetail = await api(`/api/evidence/${encodeURIComponent(selectedEvidenceId)}`);
    render();
    return;
  }
  if (action === "close-evidence") {
    selectedEvidenceId = null;
    evidenceDetail = null;
    render();
    return;
  }
  if (action === "select-regulation") {
    selectedRegulationId = target.dataset.regulationId;
    render();
    return;
  }
  if (action === "select-policy") {
    selectedPolicyId = target.dataset.policyId;
    render();
    return;
  }
  if (action === "select-mapping") {
    selectedMappingId = target.dataset.mappingId;
    render();
    return;
  }
  if (action === "create-task-from-form") {
    const input = document.querySelector("#new-task-command");
    const result = await api("/api/internalization/tasks", {
      method: "POST",
      body: JSON.stringify({
        command: input?.value?.trim() || "执行完整外规内化五步流程",
        runMode: document.querySelector("#new-task-mode")?.value || "strict",
        policyScope: document.querySelector("#new-task-scope")?.value || "托管业务制度库",
        owner: document.querySelector("#new-task-owner")?.value || "合规经理",
        autoGenerateReport: Boolean(document.querySelector("#new-task-report")?.checked)
      })
    });
    await refresh();
    navigate(`/workspace/internalization/${result.task.taskId}`);
    return;
  }
  if (action === "use-prompt") {
    const textarea = document.querySelector(`#composer-${CSS.escape(target.dataset.composerId)}`);
    if (textarea) textarea.value = target.dataset.prompt;
    textarea?.focus();
    return;
  }
  if (action === "send-follow-up") {
    const scope = target.closest(".context-agent, .agent-composer, .home-stage") || document;
    const composer = scope.querySelector(".agent-composer");
    const textarea = scope.querySelector(".agent-composer textarea");
    if (composer && textarea) {
      textarea.value = target.dataset.prompt || "";
      await sendComposerMessage(composer.dataset.composerId);
    }
    return;
  }
  if (action === "send-agent-follow-up") {
    const sessionId = currentRoute().sessionId;
    continueMockAgentSession(sessionId, target.dataset.prompt || "");
    render();
    return;
  }
  if (action === "send-agent-workspace-message") {
    const textarea = document.querySelector("#agent-workspace-input");
    if (textarea?.value.trim()) {
      continueMockAgentSession(target.dataset.sessionId, textarea.value.trim());
      textarea.value = "";
      render();
    }
    return;
  }
  if (action === "new-agent-session") {
    const session = createMockAgentSession({ question: "", context: {} });
    navigate(`/agent/session/${session.sessionId}`);
    return;
  }
  if (action === "open-agent-session") {
    navigate(`/agent/session/${target.dataset.sessionId}`);
    return;
  }
  if (action === "select-agent-tab") {
    selectedAgentTab = target.dataset.tab || "process";
    render();
    return;
  }
  if (action === "open-mock-citation") {
    selectedMockCitation = mockAgentKnowledge.citations.find((item) => item.id === target.dataset.citationId);
    render();
    return;
  }
  if (action === "close-mock-citation") {
    selectedMockCitation = null;
    render();
    return;
  }
  if (action === "download-static-artifact") {
    downloadStaticArtifact(target.dataset.sessionId, target.dataset.artifactId);
    return;
  }
  if (action === "export-agent-session") {
    downloadStaticArtifact(target.dataset.sessionId, "ART-001");
    return;
  }
  if (action === "mock-attachment") {
    app.insertAdjacentHTML("afterbegin", `<div class="toast-error">静态演示：附件入口已展示，当前不上传真实文件。</div>`);
    return;
  }
  if (action === "clear-input") {
    const textarea = document.querySelector(`#composer-${CSS.escape(target.dataset.composerId)}`);
    if (textarea) textarea.value = "";
    return;
  }
  if (action === "pick-file") {
    document.querySelector(`input.hidden-file[data-composer-id="${CSS.escape(target.dataset.composerId)}"]`)?.click();
    return;
  }
  if (action === "trigger-upload") {
    document.querySelector(`input.page-upload[data-upload-kind="${CSS.escape(target.dataset.uploadKind)}"]`)?.click();
    return;
  }
  if (action === "send-message") {
    await sendComposerMessage(target.dataset.composerId);
    return;
  }
  if (action === "stop-generation" && activeSessionId) {
    await api(`/api/agent/sessions/${encodeURIComponent(activeSessionId)}/stop`, { method: "POST", body: "{}" });
    await refresh();
    return;
  }
  if (action === "clear-session") {
    const sessionId = sessionByContext.get(target.dataset.contextKey);
    if (sessionId) {
      await api(`/api/agent/sessions/${encodeURIComponent(sessionId)}/stop`, { method: "POST", body: "{}" });
      sessionByContext.delete(target.dataset.contextKey);
      activeSessionId = null;
    }
    await refresh();
    return;
  }
  if (action === "scan-regulations") {
    await api("/api/regulations/scan", { method: "POST", body: JSON.stringify({ lookbackDays: 7 }) });
    await refresh();
    return;
  }
  if (action === "create-task-command") {
    await createTaskFromCommand(target.dataset.command || "执行完整外规内化五步流程");
    return;
  }
  if (action === "run-task") {
    await api(`/api/internalization/tasks/${encodeURIComponent(target.dataset.taskId)}/run`, { method: "POST", body: "{}" });
    await refresh();
    return;
  }
  if (action === "run-step") {
    await api(`/api/internalization/tasks/${encodeURIComponent(target.dataset.taskId)}/steps/${encodeURIComponent(target.dataset.stepId)}/run`, { method: "POST", body: "{}" });
    await refresh();
    return;
  }
  if (action === "retry-step") {
    await api(`/api/internalization/tasks/${encodeURIComponent(target.dataset.taskId)}/steps/${encodeURIComponent(target.dataset.stepId)}/retry`, { method: "POST", body: "{}" });
    await refresh();
    return;
  }
  if (action === "simulate-failure") {
    await api(`/api/tasks/${encodeURIComponent(target.dataset.taskId)}/fail-step`, { method: "POST", body: JSON.stringify({ stepId: "regulatory-mapping" }) });
    await refresh();
    return;
  }
  if (action === "generate-artifacts") {
    await api("/api/artifacts/generate", { method: "POST", body: JSON.stringify({ taskId: target.dataset.taskId }) });
    await refresh();
    navigate("/workspace/delivery");
    return;
  }
  if (action === "generate-draft-artifacts") {
    await api("/api/artifacts/generate", { method: "POST", body: JSON.stringify({ taskId: target.dataset.taskId, reportType: "draft" }) });
    await refresh();
    navigate("/workspace/delivery");
    return;
  }
  if (action === "bulk-approve") {
    await api("/api/reviews/bulk-approve", { method: "POST", body: "{}" });
    await refresh();
    return;
  }
  if (action === "review-mapping") {
    const comment = document.querySelector("#review-comment")?.value;
    await api(`/api/reviews/${encodeURIComponent(target.dataset.mappingId)}`, {
      method: "POST",
      body: JSON.stringify({
        decision: target.dataset.decision,
        comment: comment || (target.dataset.decision === "confirmed" ? "人工复核确认，可进入 Gap 分析。" : "人工复核排除，作为未承接 Gap 输入。")
      })
    });
    await refresh();
    return;
  }
  if (action === "update-mapping") {
    await api(`/api/mappings/${encodeURIComponent(target.dataset.mappingId)}`, {
      method: "PATCH",
      body: JSON.stringify({ decision: "manual_review_required", reason: "人工暂缓处理，需补充候选制度或业务解释。" })
    });
    await refresh();
    return;
  }
  if (action === "select-gap") {
    selectedGapId = target.dataset.gapId;
    render();
    return;
  }
  if (action === "select-skill") {
    selectedSkillId = target.dataset.skillId;
    render();
    return;
  }
  if (action === "toggle-skill") {
    await api(`/api/skills/${encodeURIComponent(target.dataset.skillId)}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: target.dataset.enabled === "true" })
    });
    await refresh();
    return;
  }
  if (action === "refresh") {
    await refresh();
  }
  if (action === "test-llm-provider") {
    await api("/api/agent/provider/health", { method: "POST", body: "{}" });
    await refresh();
    return;
  }
}

app.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  try {
    await handleAction(target);
  } catch (error) {
    app.insertAdjacentHTML("afterbegin", `<div class="toast-error">操作失败：${esc(error.message)}</div>`);
  }
});

app.addEventListener("change", async (event) => {
  if (event.target.dataset.action === "task-status-filter") {
    taskStatusFilter = event.target.value;
    render();
    return;
  }
  if (!event.target.matches("input[type='file']")) return;
  try {
    await uploadFile(event.target);
  } catch (error) {
    app.insertAdjacentHTML("afterbegin", `<div class="toast-error">上传失败：${esc(error.message)}</div>`);
  }
});

app.addEventListener("input", (event) => {
  if (event.target.dataset.action === "skill-search") {
    skillQuery = event.target.value;
    render();
  }
  if (event.target.dataset.action === "regulation-search") {
    regulationQuery = event.target.value;
    render();
  }
  if (event.target.dataset.action === "policy-search") {
    policyQuery = event.target.value;
    render();
  }
  if (event.target.dataset.action === "task-search") {
    taskQuery = event.target.value;
    render();
  }
});

app.addEventListener("keydown", async (event) => {
  if (event.target.matches("#agent-workspace-input") && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    const sessionId = event.target.closest(".agent-workspace-composer")?.dataset.sessionId || currentRoute().sessionId;
    if (event.target.value.trim()) {
      continueMockAgentSession(sessionId, event.target.value.trim());
      event.target.value = "";
      render();
    }
    return;
  }
  if (!event.target.matches(".agent-composer textarea")) return;
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    const composer = event.target.closest(".agent-composer");
    await sendComposerMessage(composer.dataset.composerId);
  }
});

window.addEventListener("popstate", render);

await refresh();
