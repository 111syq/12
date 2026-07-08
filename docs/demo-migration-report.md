# Demo 迁移报告

## 本轮迁移结论

当前项目已经将可访问的旧 Demo 公开业务内容、现有 seed 数据、五个 Skill 文件和交付物输出统一归集到监管内化模型。迁移遵循“不伪造原文、不伪造条款编号、不覆盖用户上传数据”的原则。

## 迁移到统一模型的数据

| 目标模型 | 数量 | 来源 | 说明 |
|---|---:|---|---|
| `RegulationDocument` | 1+4 个基础监管目录项 | seed + 旧 Demo/Skill 要求 | PBOC 主案例有条款与义务；其余目录项标明明细未导入 |
| `RegulationClause` | 20 | seed | 与 20 条监管义务一一对应 |
| `RegulatoryObligation` | 20 | seed | 五维解读字段完整 |
| `InternalPolicy` | 5 | seed | 保留制度名称、编号、层级、部门、版本和状态 |
| `InternalPolicyClause` | 40 | seed | 保留制度标签、产品标签、控制标签、风险标签、处罚标签、问题标签 |
| `MappingRecord` | 20 | seed | 保留 BM25、BGE、关键词、COSO、处罚标签和综合分 |
| `GapItem` | 20 | 计算生成 | 合规程度统一为满足、部分满足、未满足 |
| `RemediationAction` | 31 | 计算生成 | 覆盖制度、流程、系统、控制点 |
| `SkillDefinition` | 5 | `skills/*` + registry | 可启停、可查看详情 |
| `Artifact` | 14 | 构建脚本 | 映射矩阵、Gap 报告、整改方案、证据索引和 ZIP 包 |

## 数据保护说明

- 不导入邮件中的个人信息。
- 上传文件不会被 seed 覆盖；seed 仅用于初始化缺省演示数据。
- 无原文或无条款明细的数据以 `contentCompleteness` 和迁移说明标记，不生成虚假条款。

## 仍需外部配置

- 真实监管官网抓取器。
- LLM Provider。
- 第三方法律数据库。
- 生产数据库和用户权限系统。
- 2,283 条标签明细文件。
