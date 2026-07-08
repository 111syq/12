export const coreHomeModules = [
  {
    id: "regulations",
    title: "外规中心",
    description: "查看、上传和识别外部监管文件，追踪监管机构、发布日期、生效日期及适用范围。",
    icon: "file-search",
    route: "/workspace/regulations",
    enabled: true,
    status: "已启用",
    sortOrder: 1,
    accentType: "blue"
  },
  {
    id: "policies",
    title: "内部制度",
    description: "管理内部制度、办法、流程及操作规程，支持按章节和条款查询。",
    icon: "book-open",
    route: "/workspace/policies",
    enabled: true,
    status: "已启用",
    sortOrder: 2,
    accentType: "green"
  },
  {
    id: "internalization",
    title: "监管内化",
    description: "执行监管识别、监管解读、制度映射、Gap 分析和整改落地五步闭环。",
    icon: "workflow",
    route: "/workspace/internalization",
    enabled: true,
    status: "核心流程",
    sortOrder: 3,
    accentType: "indigo"
  }
];

export const extensionHomeModules = [
  {
    id: "due-diligence",
    title: "尽职调查",
    description: "复用既有尽职调查能力，支持主体画像、资料核验、负面信息和报告生成。",
    icon: "briefcase",
    route: "/workspace/due-diligence",
    enabled: true,
    status: "已接入",
    sortOrder: 10,
    accentType: "amber"
  },
  {
    id: "risk-monitoring",
    title: "风险监测",
    description: "保留既有风险监测场景，围绕预警、复核和整改跟踪形成持续监控。",
    icon: "activity",
    route: "/workspace/risk-monitoring",
    enabled: true,
    status: "已接入",
    sortOrder: 20,
    accentType: "red"
  },
  {
    id: "more-capabilities",
    title: "更多能力",
    description: "预留可配置扩展入口，后续可接入检查问答、处罚案例库或报送助手。",
    icon: "plus-grid",
    route: "/settings/modules",
    enabled: true,
    status: "可配置",
    sortOrder: 30,
    accentType: "slate"
  }
];
