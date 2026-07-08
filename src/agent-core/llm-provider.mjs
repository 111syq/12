import { llmConfig } from "../domain/config.mjs";

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function pickHighestRiskGap(gaps = []) {
  const rank = { 高: 3, 中: 2, 低: 1 };
  return [...gaps].sort((a, b) => (rank[b.riskLevel] || 0) - (rank[a.riskLevel] || 0))[0] || gaps[0];
}

function policyTitleForClause(retrieval, internalClauseId) {
  const clause = retrieval.policyClauses.find((item) => item.internalClauseId === internalClauseId);
  return clause?.policyTitle || retrieval.policies[0]?.policyTitle || "相关内部制度";
}

function citationLine(citation) {
  return `[${citation.index}] ${citation.label}`;
}

function evidenceRefs(citations = []) {
  return citations.slice(0, 5).map(citationLine).join("\n");
}

function section(title, body) {
  if (!body) return "";
  return `### ${title}\n${body}`;
}

function makeFocusItem(id, title, type, payload = {}) {
  return { id, title, type, ...payload };
}

function latestRegulationAnswer(input) {
  const { retrieval } = input;
  const doc = retrieval.regulations[0];
  const obligations = retrieval.obligations.slice(0, 6);
  const affectedPolicies = unique(retrieval.mappings.map((mapping) => policyTitleForClause(retrieval, mapping.internalClauseId))).slice(0, 5);
  const highRiskGap = pickHighestRiskGap(retrieval.gaps);
  const focusItems = [
    makeFocusItem("asset-isolation", "资产隔离从原则要求转向账户、核算、权限和异常处理的可验证隔离", "impact", { topic: "资产隔离" }),
    makeFocusItem("related-party", "关联交易管理需要覆盖识别、审批、披露和持续监测", "impact", { topic: "关联交易" }),
    makeFocusItem("data-security", "数据安全要求影响权限分级、留痕和外包数据处理", "impact", { topic: "数据安全" }),
    makeFocusItem("policy-gap", "原则性制度表述可能被判定为部分满足", "impact", { topic: "制度承接" }),
    makeFocusItem("remediation-loop", "发现问题需要形成责任、期限和验证证据闭环", "impact", { topic: "整改闭环" })
  ];
  const content = [
    section("结论", `基于当前平台已收录资料，最新代表性外规为《${doc?.title || "人民银行令〔2026〕第4号"}》。该文件由${doc?.regulator || "监管机构"}发布，发布时间为 ${doc?.publishDate || "待核验"}，生效时间为 ${doc?.effectiveDate || "待核验"}。需要说明的是，这一判断只覆盖平台当前已导入数据，不代表对全部监管机构最新发布信息的实时扫描结果。`),
    section("主要影响", focusItems.map((item, index) => `${index + 1}. ${item.title}。`).join("\n")),
    section("对内部制度的影响", affectedPolicies.length ? `当前映射结果显示，可能受影响的制度包括：${affectedPolicies.join("、")}。其中部分映射仍处于人工复核状态，正式 Gap 结论应在复核完成后再确认。` : "当前制度库尚未形成足够映射结果，只能先判断外规义务本身，不能直接下结论说内部制度已覆盖。"),
    section("风险判断", highRiskGap ? `优先关注 ${highRiskGap.gapId} 所代表的${highRiskGap.gapType}问题，风险等级为${highRiskGap.riskLevel}。如果只修改制度文字，而未同步补齐流程、系统字段、控制点和留痕证据，监管检查时仍可能被认定为落地不足。` : "当前尚未形成完整 Gap 清单，风险判断只能停留在初步层面。"),
    section("建议下一步", "先完成低置信度映射复核，再执行正式 Gap 分析；对高风险项同步从制度、流程、系统和控制点四个维度制定整改方案。若需要确认“实时最新”，建议点击扫描最近 7 天或 30 天监管发布。"),
    section("来源依据", evidenceRefs(retrieval.citations))
  ].filter(Boolean).join("\n\n");
  return { content, focusItems, referencedEntities: { regulationId: doc?.documentId, gapId: highRiskGap?.gapId } };
}

function clauseAnswer(input) {
  const { retrieval, understanding } = input;
  const clause = retrieval.clauses[0];
  const obligation = retrieval.obligations.find((item) => item.clauseId === clause?.clauseId) || retrieval.obligations[0];
  const policies = unique(retrieval.mappings.map((mapping) => policyTitleForClause(retrieval, mapping.internalClauseId))).slice(0, 4);
  const title = understanding.resolvedReferences[0]?.title || clause?.clauseNumber || "当前条款";
  const content = [
    section("结论", `${title}的核心不是停留在制度原则，而是要求机构把${obligation?.object || clause?.title || "监管要求"}转化为可执行、可检查、可追溯的业务控制。换成业务语言，就是责任部门要能说明谁负责、何时触发、如何审批、系统如何留痕、事后如何复核。`),
    section("监管意图", obligation?.regulatoryIntent?.objective || "该条款意在压实金融机构对重点托管业务环节的内控责任，避免制度承接停留在原则性表述。"),
    section("监管要求", [
      obligation?.originalText || clause?.originalText,
      obligation?.operatingRequirements?.length ? `实际落地要求包括：${obligation.operatingRequirements.slice(0, 3).join("；")}。` : "",
      obligation?.inspectionFocus?.length ? `检查重点通常会落在：${obligation.inspectionFocus.slice(0, 3).join("；")}。` : ""
    ].filter(Boolean).join("\n")),
    section("对制度的影响", policies.length ? `相关内部制度至少应检查 ${policies.join("、")} 是否存在明确承接。若制度只有原则性描述，没有覆盖适用范围、审批流程、证据留存和责任主体，通常只能判断为部分满足。` : "当前没有足够映射记录确认已被内部制度完整承接，建议先做条款级映射。"),
    section("风险提示", "未复核映射只能作为临时判断；如果监管原文、内部制度版本或业务适用范围不完整，不能直接生成正式结论。"),
    section("来源依据", evidenceRefs(retrieval.citations))
  ].filter(Boolean).join("\n\n");
  return {
    content,
    focusItems: [
      makeFocusItem("clause-obligation", `${title}的监管义务`, "obligation", { clauseId: clause?.clauseId, obligationId: obligation?.obligationId }),
      makeFocusItem("clause-policy-impact", "受影响内部制度", "mapping", { policyTitles: policies })
    ],
    referencedEntities: { clauseId: clause?.clauseId, obligationId: obligation?.obligationId }
  };
}

function mappingAnswer(input) {
  const { retrieval, question } = input;
  const mappings = retrieval.mappings.slice(0, 6);
  const focusItems = mappings.map((mapping) =>
    makeFocusItem(mapping.mappingId, `${mapping.mappingId}：${policyTitleForClause(retrieval, mapping.internalClauseId)}`, "mapping", {
      mappingId: mapping.mappingId,
      confidence: mapping.confidence,
      score: mapping.scores?.finalScore
    })
  );
  const low = mappings.filter((mapping) => mapping.decision === "manual_review_required" || mapping.confidence === "low");
  const content = [
    section("结论", mappings.length ? `当前问题涉及 ${mappings.length} 条制度映射候选。它们不能只看制度名称是否相似，更要看监管意图、适用范围、操作要求、检查重点和证据留存是否同时承接。` : "当前没有找到足够的制度映射记录，不能直接判断内部制度已经覆盖外规。"),
    section("映射分析", mappings.map((mapping) => {
      const policyTitle = policyTitleForClause(retrieval, mapping.internalClauseId);
      const score = Math.round(Number(mapping.scores?.finalScore || 0) * 100);
      return `- ${mapping.mappingId}：候选制度为《${policyTitle}》，综合置信度约 ${score}%。${mapping.decisionReason || "需结合条款语义和制度版本确认。"}${mapping.decision === "manual_review_required" ? "该项需人工复核后才能进入正式 Gap 结论。" : ""}`;
    }).join("\n")),
    section("不确定因素", low.length ? `低置信度项主要来自术语不完全一致、制度版本可能滞后、适用范围与监管条款不完全重合，或五信号评分存在冲突。${/确认/.test(question) ? "如果确认该映射，相关 Gap 和整改草案应重新计算，旧结果会被标记为需重新计算或临时结果。" : ""}` : "当前映射未发现明显低置信度阻断项，但正式报告仍建议保留抽样复核。"),
    section("建议行动", low.length ? `优先复核 ${low.slice(0, 4).map((item) => item.mappingId).join("、")}；确认可承接的候选后再运行正式 Gap 分析，排除项应进入未承接或资料不足判断。` : "可以进入 Gap 分析，重点查看是否存在制度表述过于原则、流程证据不足或系统字段缺失。"),
    section("来源依据", evidenceRefs(retrieval.citations))
  ].filter(Boolean).join("\n\n");
  return { content, focusItems, referencedEntities: { mappingId: mappings[0]?.mappingId } };
}

function gapAnswer(input) {
  const { retrieval, understanding } = input;
  const gaps = retrieval.gaps.slice(0, 8);
  const highest = pickHighestRiskGap(gaps);
  const target = understanding.normalizedQuestion.includes("最高") ? highest : gaps[0];
  const orderedFocus = [target, ...gaps.filter((gap) => gap.gapId !== target?.gapId)].filter(Boolean);
  const focusItems = orderedFocus.slice(0, 5).map((gap) => makeFocusItem(gap.gapId, `${gap.businessArea || gap.gapType}：${gap.satisfaction} / ${gap.riskLevel}`, "gap", { gapId: gap.gapId, riskLevel: gap.riskLevel }));
  const content = [
    section("结论", target ? `当前最需要关注的是 ${target.gapId}：${target.gapType}，满足程度为${target.satisfaction}，风险等级为${target.riskLevel}。这一结论基于当前映射和 Gap 数据；如果上游映射尚未复核，应视为临时分析。` : "当前没有足够 Gap 数据形成正式判断。"),
    section("具体差距", gaps.slice(0, 5).map((gap) => `- ${gap.gapId}：${gap.businessArea || "相关业务"}存在${gap.gapType}，缺失要素包括${(gap.missingElements || []).slice(0, 4).join("、") || "待补充资料"}。`).join("\n")),
    section("风险影响", target ? `该类问题会影响制度承接完整性、流程可执行性和检查证据充分性。若监管检查要求穿透到执行证据，仅有制度文字可能不足以证明已落实。` : "缺少已确认映射时，不宜扩大解释为正式风险结论。"),
    section("建议措施", target ? `建议围绕 ${target.gapId} 先补齐适用范围、责任主体、审批或监测流程、系统留痕字段和验收证据，再安排复核。高风险项建议由业务、合规、科技和运营共同确认。` : "建议先完成制度映射复核。"),
    section("来源依据", evidenceRefs(retrieval.citations))
  ].filter(Boolean).join("\n\n");
  return { content, focusItems, referencedEntities: { gapId: target?.gapId, mappingId: target?.mappingId } };
}

function remediationAnswer(input) {
  const { retrieval, understanding } = input;
  const targetGapId = understanding.resolvedReferences.find((item) => item.type === "gap")?.id || retrieval.gaps[0]?.gapId;
  const actions = retrieval.remediations.length ? retrieval.remediations : [];
  const targetActions = actions.filter((item) => !targetGapId || item.gapId === targetGapId).slice(0, 6);
  const source = targetActions.length ? targetActions : actions.slice(0, 6);
  const content = [
    section("结论", source.length ? `建议围绕 ${targetGapId || "当前 Gap"} 从制度、流程、系统和控制点四个维度整改，而不是只改制度文字。这样才能把监管要求转化为可执行、可验收的闭环。` : "当前缺少可直接落地的整改动作，建议先完成映射复核和 Gap 分析。"),
    section("整改方案", source.map((item) => `- ${item.dimension || item.actionType}：${item.description || item.title}责任部门建议为${item.ownerDepartment || item.responsibleDepartment || "待明确"}，目标日期 ${item.targetDate || item.dueDate || "待排期"}，交付物包括${(item.deliverables || item.requiredEvidence || []).slice(0, 3).join("、") || "制度修订说明、复核记录和执行证据"}。`).join("\n")),
    section("制度条款草案", source[0]?.proposedClause || source[0]?.draftClause ? `${source[0].proposedClause || source[0].draftClause}\n\n本内容由 AI 辅助生成，须经法律合规部门审查后使用。` : "如需起草具体条款，请说明希望修订的制度、适用范围和责任部门；也可以继续追问“先帮我起草适用范围条款”。"),
    section("验收标准", "整改完成后至少应能提供修订前后对照、审批记录、流程或系统配置证据、抽样检查记录，以及业务和合规复核意见。"),
    section("来源依据", evidenceRefs(retrieval.citations))
  ].filter(Boolean).join("\n\n");
  return {
    content,
    focusItems: source.map((item) => makeFocusItem(item.remediationId || item.actionId, item.title || item.description, "remediation", { gapId: item.gapId })),
    referencedEntities: { gapId: targetGapId, remediationId: source[0]?.remediationId }
  };
}

function chooseDemoAnswer(input) {
  const question = input.understanding.normalizedQuestion || input.question;
  if (/整改|修订|起草|条款草案|系统改造|控制点/i.test(question)) return remediationAnswer(input);
  if (/Gap|差距|缺口|不足|风险最高|是否满足|覆盖.*外规|满足.*要求/i.test(question)) return gapAnswer(input);
  if (/映射|影响哪些制度|影响.*内部制度|影响.*制度|哪些制度|低置信度|人工复核|MAP|确认它|确认.*变化/i.test(question)) return mappingAnswer(input);
  if (/第.+条|条款|强制性|适用对象|监管意图|资产隔离具体|解读/i.test(question)) return clauseAnswer(input);
  return latestRegulationAnswer(input);
}

export class DemoProvider {
  constructor(config = llmConfig) {
    this.config = config;
  }

  async *streamChat(input) {
    const answer = chooseDemoAnswer(input);
    yield {
      type: "content_delta",
      content: answer.content,
      structuredContent: {
        focusItems: answer.focusItems,
        referencedEntities: answer.referencedEntities,
        providerMode: "demo"
      }
    };
  }

  async generateStructured(input) {
    return chooseDemoAnswer(input);
  }

  async healthCheck() {
    return {
      status: "demo",
      provider: "DemoProvider",
      model: this.config.model,
      checkedAt: new Date().toISOString(),
      message: "当前为演示回答模式，回答基于平台内置数据生成，未连接正式大模型服务。"
    };
  }
}

export class OpenAICompatibleProvider {
  constructor(config = llmConfig) {
    this.config = config;
  }

  async *streamChat(input) {
    if (!this.config.apiKeyConfigured) throw new Error("LLM_API_KEY is not configured");
    const baseUrl = this.config.baseUrl || process.env.LLM_BASE_URL || "https://api.openai.com/v1";
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.LLM_API_KEY}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: this.config.model,
        temperature: Number(process.env.LLM_TEMPERATURE || 0.2),
        max_tokens: Number(process.env.LLM_MAX_TOKENS || 1800),
        messages: input.messages,
        stream: false
      })
    });
    if (!response.ok) throw new Error(`LLM provider failed: ${response.status}`);
    const payload = await response.json();
    yield {
      type: "content_delta",
      content: payload.choices?.[0]?.message?.content || "",
      structuredContent: { providerMode: "external" }
    };
  }

  async generateStructured(input) {
    const chunks = [];
    for await (const chunk of this.streamChat(input)) chunks.push(chunk.content);
    return { content: chunks.join("") };
  }

  async healthCheck() {
    return {
      status: this.config.apiKeyConfigured ? "configured" : "missing",
      provider: process.env.LLM_PROVIDER || "openai-compatible",
      model: this.config.model,
      checkedAt: new Date().toISOString()
    };
  }
}

export function createLLMProvider(config = llmConfig) {
  if (config.mode === "external") return new OpenAICompatibleProvider(config);
  return new DemoProvider(config);
}

export function generateFollowUps(answer, input) {
  const items = answer.structuredContent?.focusItems || [];
  const first = items[0];
  const second = items[1];
  const question = input.question || "";
  if (/整改|修订|起草/i.test(question)) {
    return ["这些整改动作如何排期？", "需要哪些验收证据？", "哪一项需要系统改造？"].slice(0, 3);
  }
  if (/Gap|差距|风险/i.test(question)) {
    return ["针对风险最高项生成整改建议", "哪些映射需要先复核？", "起草适用范围修订条款"];
  }
  if (/映射|制度|复核|MAP/i.test(question)) {
    return ["如果我确认它，会有什么变化？", "这项映射影响哪些 Gap？", "生成复核意见草案"];
  }
  return [
    second ? `${second.title}会影响哪些内部制度？` : "这些要求影响哪些内部制度？",
    first ? `详细解读${first.topic || first.title}` : "详细解读资产隔离要求",
    "识别可能存在的高风险 Gap",
    "生成初步整改建议"
  ].slice(0, 4);
}
