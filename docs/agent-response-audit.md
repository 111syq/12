# Agent Response Audit

## 固定回答根因

上一版 Agent 虽然已经停止“发送后跳转”，但最终回答仍由 `src/agent-core/orchestrator.mjs` 中的规则函数直接拼接，包括 `buildIdentificationAnswer`、`buildDecomposerAnswer`、`buildMappingAnswer`、`buildGapAnswer`、`buildRemediationAnswer` 和 `buildTaskAnswer`。这些函数按 Skill 类型返回固定结构，缺少模型调用、对话历史、指代解析和完整 RAG 上下文。

## 当前回答链路

当前链路已改为：

`User Message -> AgentContextBuilder -> IntentClassifier -> QueryUnderstandingResult -> RetrievalService -> SkillContext -> PromptAssembler -> LLMProvider.streamChat() -> CitationValidator -> MessagePersistence -> Frontend Message Stream`

## 是否调用真实模型

- 当配置 `LLM_API_KEY` 时，`createLLMProvider()` 使用 `OpenAICompatibleProvider`，通过 `LLM_BASE_URL` 或默认 OpenAI-compatible `/chat/completions` 接口调用正式模型。
- 未配置密钥时，使用 `DemoProvider`。DemoProvider 不再返回固定短文案，而是根据问题、当前页面对象、检索结果、Skill 结构化输出和最近会话动态生成回答。

## 历史消息提交

每轮请求会读取同一 `sessionId` 下最近消息，并生成：

- `conversationSummary`
- 最近 12 条对话消息
- 上一轮 `structuredContent.focusItems`
- 上一轮 `referencedEntities`

这些内容会进入正式模型 prompt；DemoProvider 也使用这些结构解析“它、这个、第二点、上述内容”等指代。

## 检索结果提交

`src/agent-core/retrieval-service.mjs` 统一提供：

- `searchRegulations()`
- `searchRegulationClauses()`
- `searchRegulatoryObligations()`
- `searchPolicies()`
- `searchPolicyClauses()`
- `searchMappings()`
- `searchGapItems()`
- `searchRemediationActions()`
- `searchEvidence()`
- `searchTaskResults()`
- `searchConversationHistory()`

检索结果会以结构化上下文提交给 Provider，包含标题、条款号、正文、来源、版本、日期、置信度、实体 ID 和引用信息。

## Skill 是否执行

当前演示环境中的 Skill Tool 仍为确定性结构化执行器，读取平台已有 seed 数据和任务结果；它不再直接生成最终自然语言答案，而是将结构化输出放入 `skillContext`，由 Provider 生成最终专业回答。

## 固定模板清理

旧的最终回答模板函数已从主回答链路移除。保留的规则逻辑仅用于：

- 意图识别
- 检索范围选择
- Skill 选择
- 执行确认
- 操作按钮建议

工具状态如“已检索资料”“已将 Skill 结果提交给回答模型”只作为轻量状态行，不再作为最终回答。

## DemoProvider 进入条件

当 `LLM_API_KEY` 未配置时进入 DemoProvider。页面会显示“当前为演示回答模式，回答基于平台内置数据生成，未连接正式大模型服务。”DemoProvider 不伪造实时扫描结果；涉及“最新/最近”时会说明数据范围仅限平台当前已收录资料。

## 环境变量

- `LLM_PROVIDER`
- `LLM_API_KEY`
- `LLM_BASE_URL`
- `LLM_MODEL`
- `LLM_TEMPERATURE`
- `LLM_MAX_TOKENS`

设置页通过 `/api/agent/provider/health` 显示 Provider、模型、密钥状态、服务地址和最近测试时间。
