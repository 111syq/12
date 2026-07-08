# 监管内化智能体平台

本项目是一个可运行的监管合规 Demo 产品化改造版本，使用 Node.js 原生 HTTP 服务、原生前端和 JSON 状态库实现，不依赖写死的模型密钥。

## 技术栈

- Runtime: Node.js 20+
- Frontend: HTML/CSS/JavaScript
- Backend: Node.js HTTP server
- State: `data/state.json`
- Artifacts: `outputs/`
- Skills: `skills/*/SKILL.md`

## 本地运行

```bash
npm run seed
npm run dev
```

默认访问 `http://127.0.0.1:4173`。

## 测试与构建

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## 环境变量

- `PORT`: 服务端口，默认 `4173`
- `HOST`: 服务地址，默认 `127.0.0.1`
- `LLM_API_KEY`: 外部模型密钥，未配置时 UI 标记为演示模式
- `LLM_BASE_URL`: 外部模型服务地址
- `LLM_MODEL`: 模型名称
- `PYTHON`: 交付物生成脚本使用的 Python

## 核心页面

- `/`: 首页六入口与主对话框
- `/workspace/regulations`: 外规中心
- `/workspace/policies`: 内部制度
- `/workspace/internalization`: 监管内化五步流程
- `/workspace/review`: 人工复核
- `/workspace/delivery`: 交付成果
- `/settings/skills`: Skill 管理
