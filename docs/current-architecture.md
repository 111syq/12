# 当前架构审计

## 技术栈

- 前端：原生 JavaScript 单页应用，入口为 `src/web/index.html`、`src/web/app.js`、`src/web/styles.css`。
- 后端：Node.js `http` 服务，入口为 `server.mjs`，API 路由集中在 `src/server/api.mjs`。
- 状态管理：文件型状态库，`src/domain/state-store.mjs` 读写 `data/state.json`；无外部数据库。
- 路由：前端通过 History API 判断路径；后端静态资源 fallback 到 `index.html`。
- 构建：`scripts/build.mjs` 调用 Artifact 生成器并写入 `outputs/build-report.json`。

## 数据来源

| 类型 | 当前来源 | 是否持久化 | 说明 |
| --- | --- | --- | --- |
| 外规文件 | `src/domain/seed.mjs`、上传 API | 是 | seed 中含 1 份官方样例和 4 份目录迁移样例；上传数据 `isDemo=false` |
| 外规条款/义务 | `seed.mjs` 结构化生成 | 是 | 基于人民银行令样例生成 20 条义务 |
| 内部制度/条款 | `seed.mjs` 结构化生成 | 是 | 5 份制度、40 条条款 |
| 映射关系 | `seed.mjs` 五信号分数 | 是 | 包含 BM25、Embedding、Keyword、COSO、Penalty、Final Score |
| Gap | `src/domain/gap-engine.mjs` 计算 | 是 | 由映射和义务计算，支持 `provisional/stale` |
| 整改 | `src/domain/remediation-engine.mjs` 计算 | 是 | 四维整改：制度、流程、系统、控制点 |
| Agent 会话 | `orchestrator.mjs` API 写入 | 是 | 按页面上下文复用会话 |
| Skill/Step 运行 | `orchestrator.mjs` 记录 | 是 | 新增 `stepRuns`、`skillRuns` |
| 证据链 | `orchestrator.mjs` 汇总 | 是 | `EvidenceChain` 从原文到整改行动 |
| 交付物 | `scripts/generate_artifacts.py` | 文件 + 状态 | 输出到 `outputs/delivery/<taskId>/<version>` |

## 页面与按钮行为

- `/`：首页六个能力入口和 Agent，入口来自固定核心模块 + `homeModules`。
- `/workspace/regulations`：外规列表、筛选、选中摘要、外规 Agent；上传/扫描/详情/识别/加入任务均走 API 或路由。
- `/workspace/policies`：制度列表、选中摘要、制度 Agent；上传/详情/覆盖检查有实际行为。
- `/workspace/internalization`：任务状态、五步流程、待复核映射、Gap、整改、执行记录与任务 Agent。
- `/workspace/review`：三栏人工复核台，确认/排除/暂缓写 ReviewRecord。
- `/workspace/tasks`：任务表格与新建任务表单，支持严格/草稿模式。
- `/settings/skills`：Skill 管理，启停会影响 Agent 路由。

## 已知限制

- 当前没有真实外部数据库，持久化依赖 `data/state.json`。
- 线上旧 Demo 只能访问公开页面，未发现可直接导入的旧代码仓库或历史 Git 分支。
- 标签体系只识别到 6 类、2,283 条统计口径，未发现明细文件，因此不伪造标签明细。
