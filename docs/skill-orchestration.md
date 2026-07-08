# Skill 编排说明

## 角色划分

- Agent：交互和调度层，负责识别意图、携带上下文、选择 Skill、解释执行状态、引导复核和交付。
- Skill：专业执行单元，五个核心 Skill 固定按监管内化链路组织。
- Orchestrator：统一维护任务、步骤、SkillRun、StepRun、证据链、复核记录、Artifact 和审计。

## 五步主链路

1. `regulatory-identification`：监管识别，发现/上传/解析外规并保存来源证据。
2. `regulatory-decomposer`：监管解读，生成条款、义务和五维解读。
3. `regulatory-mapping`：制度映射，生成五信号分数和复核队列。
4. `regulation-gap-analysis`：Gap 分析，比较外规、内规、范围、时限、证据和控制。
5. `remediation-implementation`：整改落地，生成制度、流程、系统、控制点四维行动。

## 路由矩阵

| 用户意图 | executionMode | Skill 序列 |
| --- | --- | --- |
| 扫描最近七天新规 | `single-skill` | `regulatory-identification` |
| 解释当前文件第八条 | `single-skill` + `clause-level` | `regulatory-decomposer` |
| 映射当前外规到内部制度 | `single-skill` | `regulatory-mapping` |
| 该制度是否满足监管要求 | `combined` | `regulatory-mapping` → `regulation-gap-analysis` |
| 生成整改方案 | `combined` | `regulation-gap-analysis` → `remediation-implementation` |
| 完成该新规的全面内化 | `full-five-step` | 五步全链路 |
| 查询之前的分析结果 | `read-existing` | 不执行 Skill |

## 状态机

统一状态：

- `not_started`
- `queued`
- `running`
- `review_required`
- `provisional`
- `blocked`
- `stale`
- `failed`
- `completed`
- `cancelled`

进度权重：

- 监管识别 15%
- 监管解读 25%
- 制度映射 25%
- Gap 分析 20%
- 整改落地 15%

状态折算：

- `not_started` 0%
- `queued` 5%
- `running` 30%
- `review_required` 60%
- `provisional` 70%
- `blocked` 0%
- `stale` 40%
- `failed` 30%
- `completed` 100%

## 严格模式与草稿模式

- 严格模式默认启用。存在低置信度映射待复核时，Gap 和整改步骤为 `blocked`，正式报告不可生成。
- 草稿模式允许继续生成临时 Gap 和整改，状态为 `provisional`，报告带水印，不能作为正式报告。
- 草稿模式下复核完成后，受影响 Gap 和整改标记为 `stale`，提示重新运行。

## 运行记录

每次执行写入：

- `stepRunId`
- `skillRunId`
- `taskId`
- `sessionId`
- `inputSnapshot`
- `outputSnapshot`
- `startedAt`
- `completedAt`
- `status`
- `error`
- `retryCount`
- `sourceEvidenceIds`
- `artifactIds`
- `reviewStatus`
- `version`
