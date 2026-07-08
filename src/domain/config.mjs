export const mappingThresholds = Object.freeze({
  high: 0.86,
  medium: 0.68,
  low: 0.5
});

export const taskStatuses = Object.freeze([
  "not_started",
  "queued",
  "running",
  "review_required",
  "provisional",
  "blocked",
  "stale",
  "failed",
  "completed",
  "cancelled"
]);

export const stepStatuses = Object.freeze([
  "not_started",
  "queued",
  "running",
  "review_required",
  "provisional",
  "blocked",
  "stale",
  "failed",
  "completed",
  "cancelled"
]);

export const skillOrder = [
  "regulatory-identification",
  "regulatory-decomposer",
  "regulatory-mapping",
  "regulation-gap-analysis",
  "remediation-implementation"
];

export const stepWeights = Object.freeze({
  "regulatory-identification": 15,
  "regulatory-decomposer": 25,
  "regulatory-mapping": 25,
  "regulation-gap-analysis": 20,
  "remediation-implementation": 15
});

export const statusProgressFactors = Object.freeze({
  not_started: 0,
  queued: 5,
  running: 30,
  review_required: 60,
  provisional: 70,
  blocked: 0,
  stale: 40,
  failed: 30,
  completed: 100,
  cancelled: 0
});

export const llmConfig = Object.freeze({
  mode: process.env.LLM_API_KEY ? "external" : "demo",
  provider: process.env.LLM_PROVIDER || (process.env.LLM_API_KEY ? "openai-compatible" : "demo"),
  model: process.env.LLM_MODEL || "demo-regulatory-agent",
  baseUrl: process.env.LLM_BASE_URL || "",
  temperature: Number(process.env.LLM_TEMPERATURE || 0.2),
  maxTokens: Number(process.env.LLM_MAX_TOKENS || 1800),
  baseUrlConfigured: Boolean(process.env.LLM_BASE_URL),
  apiKeyConfigured: Boolean(process.env.LLM_API_KEY)
});

export const pythonExecutable =
  process.env.PYTHON ||
  "/Users/qiuqiu/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3";
