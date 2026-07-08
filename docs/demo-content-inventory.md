# Demo 内容清单

审计时间：2026-07-07

## 数据来源

| 数据来源 | 实体类型 | 记录数量 | 已迁移 | 目标模型 | 演示数据 | 原文 | 条款 | 来源链接 | 结构化结果 | 遗漏原因 |
|---|---:|---:|---|---|---|---|---|---|---|---|
| 线上旧 Demo `https://regulation.zeabur.app/` | 首页、外规内化、尽调、风险监测摘要 | 1 个公开 HTML 页面 | 是 | `meta.onlineDemoObserved`、`homeModules`、场景页 | 是 | 部分 | 部分 | 是 | 部分 | 只暴露公开页面，未发现可下载数据库 |
| `src/domain/seed.mjs` | 外规文件 | 1 | 是 | `RegulationDocument` | 是 | 是 | 是 | 是 | 是 | 无 |
| `src/domain/seed.mjs` | 监管义务 | 20 | 是 | `RegulatoryObligation` | 是 | 是 | 是 | 是 | 是 | 无 |
| `src/domain/seed.mjs` | 内部制度 | 5 | 是 | `InternalPolicy` | 是 | 否 | 是 | 否 | 是 | 制度正文为 seed 片段 |
| `src/domain/seed.mjs` | 内部制度条款 | 40 | 是 | `InternalPolicyClause` | 是 | 是 | 是 | 否 | 是 | 无 |
| `src/domain/seed.mjs` | 映射关系 | 20 | 是 | `MappingRecord` | 是 | 是 | 是 | 是 | 是 | 无 |
| `src/domain/seed.mjs` | Gap 项 | 20 | 是 | `GapItem` | 是 | 是 | 是 | 是 | 是 | 无 |
| `src/domain/seed.mjs` | 整改措施 | 31 | 是 | `RemediationAction` | 是 | 是 | 是 | 是 | 是 | 无 |
| `outputs/delivery/TASK-2026-0001/*` | 报告与交付物 | 14 类文件 | 是 | `Artifact` | 是 | 是 | 是 | 是 | 是 | 多版本保留，最新由构建生成 |
| `skills/*` | Skill 定义 | 5 | 是 | `SkillDefinition` | 是 | 是 | 不适用 | 不适用 | 是 | 无 |
| `work/extracted_materials.md` | 旧 Skill 与旧页面片段 | 1 个汇总文件 | 部分 | `SkillDefinition`、`demoMigrationNotes` | 是 | 部分 | 部分 | 部分 | 部分 | 后半段存在编码损坏，仅迁移可读业务要求 |
| 旧资料标签基准 | 标签体系 | 6 大类、2,283 条基准 | 部分 | `tagTaxonomy` | 是 | 否 | 否 | 否 | 汇总 | 标签基准已知，明细数据尚未导入 |

## 已确认保留内容

- 旧 Demo 的外规内化、尽职调查、风险监测三个场景入口。
- 旧 Demo 的人民银行令〔2026〕第4号案例。
- 旧 Demo 的待复核、高风险差距、既有报告和控制点监测语义。
- 五个核心 Skill 的顺序、输入输出、触发词和交付格式。
- 现有映射矩阵、Gap 报告、整改方案、证据索引和审计日志交付物。

## 未迁移或部分迁移

- 旧 Demo 未公开后端数据库、真实只读 API 和完整静态 JSON。
- `work/extracted_materials.md` 后半段存在乱码，无法作为权威条款明细。
- 2,283 条标签只发现汇总口径，未发现可完整导入的标签明细文件。
- 邮件附件未导入个人姓名、邮箱、电话号码或签名，仅保留业务流程与交付格式要求。
