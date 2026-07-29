export * from "./errors";

// ---------- 端点配置 ----------
export interface EndpointConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

// 默认端点占位：真实地址/密钥请通过环境变量（LLM_BASE_URL / LLM_API_KEY / LLM_MODEL）
// 或设置页保存，切勿把真实凭据提交到代码仓库。
export const DEFAULT_ENDPOINT: EndpointConfig = {
  baseUrl: "http://127.0.0.1:8000/v1",
  apiKey: "",
  model: "glm-5.2",
};

// ---------- 测评运行 ----------
export type RunType = "quality" | "perf" | "code" | "capacity" | "longctx" | "stability" | "toolcall" | "modelcompare";
export type RunStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "stopped";

export const RUN_TYPE_LABEL: Record<RunType, string> = {
  quality: "质量测评",
  perf: "性能压测",
  code: "代码测评",
  capacity: "容量压测",
  longctx: "长上下文",
  stability: "稳定性",
  toolcall: "工具调用",
  modelcompare: "多模型对比",
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending: "排队中",
  running: "运行中",
  completed: "已完成",
  failed: "失败",
  stopped: "已停止",
};

// ---------- 质量测评结果汇总 ----------
export interface CategoryScore {
  key: string;
  label: string;
  total: number;
  passed: number;
  score: number; // 0-100
}

export interface QualitySummary {
  total: number;
  passed: number;
  score: number; // 0-100
  categories: CategoryScore[];
  avgTtftMs: number | null;
  avgTotalMs: number | null;
  avgTps: number | null;
  totalTokens: number;
  durationMs: number;
}

// ---------- 性能测评结果汇总 ----------
export interface LatencyStats {
  rounds: number;
  succeeded: number;
  avgTtftMs: number;
  p50TtftMs: number;
  p95TtftMs: number;
  avgTotalMs: number;
  p50TotalMs: number;
  p95TotalMs: number;
  avgTps: number;
  minTps: number;
  maxTps: number;
  avgCompletionTokens: number;
}

export interface PrefillStats {
  promptTokens: number;
  ttftMs: number;
  prefillTps: number;
}

export interface StressStats {
  concurrency: number;
  requests: number;
  succeeded: number;
  failed: number;
  wallMs: number;
  qps: number;
  throughputTps: number;
  totalCompletionTokens: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgTtftMs: number;
}

export interface PerfSummary {
  latency: LatencyStats | null;
  prefill: PrefillStats | null;
  stress: StressStats | null;
  durationMs: number;
}

// ---------- 代码测评结果汇总 ----------
export interface CodeDifficultyStat {
  difficulty: string;
  problems: number;
  solved: number; // 至少一个样本通过
}

export interface CodeSummary {
  totalProblems: number;
  totalSamples: number;
  passedSamples: number;
  pass1: number; // 0-100：通过样本 / 总样本
  passk: number; // 0-100：任一样本通过的题目占比
  samplesPerProblem: number;
  byDifficulty: CodeDifficultyStat[];
  avgTtftMs: number | null;
  avgTps: number | null;
  durationMs: number;
}

// ---------- 单次对话指标 ----------
export interface ChatMetrics {
  content: string;
  reasoning: string;
  ttftMs: number | null;
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number | null;
  decodeTps: number | null;
  finishReason: string | null;
}

// ---------- 评分器 ----------
export type Grader =
  | { type: "number"; expected: number }
  | { type: "contains"; expected: string } // 多个可接受答案用 | 分隔
  | { type: "regex"; pattern: string }
  | { type: "json"; expect: Record<string, unknown> }
  | { type: "charCount"; max: number }
  | { type: "allOf"; graders: Grader[] };

export interface QualityCase {
  id: string;
  category: string;
  categoryLabel: string;
  difficulty: "简单" | "中等" | "困难";
  prompt: string;
  expectedDesc: string;
  grader: Grader;
}

export interface GradeResult {
  passed: boolean;
  detail: string;
}

// ---------- 运行配置 ----------
export interface QualityRunConfig {
  endpoint: EndpointConfig;
  maxTokens: number;
  temperature: number;
  caseIds: string[];
}

export interface PerfRunConfig {
  endpoint: EndpointConfig;
  maxTokens: number;
  temperature: number;
  latencyRounds: number;
  latencyPrompt: string;
  includePrefill: boolean;
  stressConcurrency: number;
  stressRequests: number;
}

// ---------- 连接测试 ----------
export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  models: string[];
  maxModelLen: number | null;
  error: string | null;
}

// ---------- 模型能力画像 ----------
export interface ModelCapabilities {
  modelId: string;
  maxModelLen: number | null;
  serverType: string; // vLLM / OpenAI 兼容接口
  serverVersion: string | null;
  supportsThinking: boolean;
  thinkingToggleable: boolean;
  supportsToolCall: boolean;
  supportsStreaming: boolean;
  quantization: string; // 量化信息（vLLM 默认不暴露则给出说明）
  gpuMemoryUtilization: number | null; // 0-100
  prefixCaching: boolean | null;
  kvCacheBlocks: number | null;
  kvCacheTokens: number | null; // 可供并发使用的 KV 缓存总量
  notes: string[];
  probedAt: string;
}

// ---------- 容量（并发阶梯）压测 ----------
export interface CapacityStep {
  concurrency: number;
  requests: number;
  succeeded: number;
  failed: number;
  wallMs: number;
  qps: number;
  throughputTps: number;
  avgTtftMs: number;
  p50TtftMs: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgPerUserTps: number;
  totalCompletionTokens: number;
}

export interface CapacitySummary {
  steps: CapacityStep[];
  peakThroughputTps: number;
  peakConcurrency: number;
  saturationConcurrency: number | null; // 吞吐不再显著增长的拐点
  kneeConcurrency: number | null; // P95 延迟超过阈值的拐点
  recommendedConcurrency: number;
  ttftThresholdMs: number;
  latencyThresholdMs: number;
  maxErrorRatePct: number;
  durationMs: number;
}

// ---------- 机器资源指标（由部署机上采集脚本上报） ----------
export interface MachineMetricsPayload {
  hostname?: string;
  cpuPercent?: number | null;
  memUsedMb?: number | null;
  memTotalMb?: number | null;
  memPercent?: number | null;
  gpuName?: string | null;
  gpuUtilPercent?: number | null;
  gpuMemUsedMb?: number | null;
  gpuMemTotalMb?: number | null;
  gpuTempC?: number | null;
  gpuPowerW?: number | null;
  sampledAt?: string;
}

export interface MachineMetricsDTO {
  id: number;
  hostname: string | null;
  cpuPercent: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  memPercent: number | null;
  gpuName: string | null;
  gpuUtilPercent: number | null;
  gpuMemUsedMb: number | null;
  gpuMemTotalMb: number | null;
  gpuTempC: number | null;
  gpuPowerW: number | null;
  sampledAt: Date | string | null;
  createdAt: Date | string;
}

// ---------- 长上下文检索测评 ----------
export interface LongCtxCell {
  contextLen: number;
  depthPct: number;
  passed: boolean;
  ttftMs: number | null;
  promptTokens: number;
}

export interface LongCtxSummary {
  total: number;
  passed: number;
  accuracy: number; // 0-100
  cells: LongCtxCell[];
  byLength: { length: number; total: number; passed: number; acc: number }[];
  byDepth: { depth: number; total: number; passed: number; acc: number }[];
  maxLenFullyPassed: number; // 全部通过的最大上下文长度
  avgTtftMs: number | null;
  durationMs: number;
}

// ---------- 稳定性/一致性测评 ----------
export interface StabilitySample {
  answer: string;
  totalMs: number;
  completionTokens: number;
}
export interface StabilityPromptResult {
  prompt: string;
  samples: StabilitySample[];
  exactMatchRate: number;
  avgSimilarity: number;
  distinctAnswers: number;
  consistencyScore: number;
}
export interface StabilitySummary {
  n: number;
  temperature: number;
  promptCount: number;
  overallConsistency: number;
  exactMatchRate: number;
  avgSimilarity: number;
  results: StabilityPromptResult[];
  durationMs: number;
}

// ---------- 工具调用测评 ----------
export interface ToolCallCategoryStat {
  key: string;
  label: string;
  total: number;
  passed: number;
  score: number;
}
export interface ToolCallSummary {
  total: number;
  passed: number;
  accuracy: number;
  categories: ToolCallCategoryStat[];
  durationMs: number;
}

// ---------- 多端点 ----------
export interface EndpointProfile extends EndpointConfig {
  id: string;
  name: string;
}

// ---------- 多模型对比 ----------
export interface ModelCompareCell {
  endpointId: string;
  model: string;
  passed: boolean | null; // null=请求失败
  answer: string;
  totalMs: number;
  decodeTps: number | null;
  error: string | null;
}
export interface ModelCompareRow {
  caseId: string;
  category: string;
  categoryLabel: string;
  prompt: string;
  cells: ModelCompareCell[];
}
export interface ModelCompareEndpointStat {
  endpointId: string;
  model: string;
  total: number;
  passed: number;
  score: number;
  avgTotalMs: number;
  avgTps: number | null;
}
export interface ModelCompareSummary {
  caseCount: number;
  endpoints: ModelCompareEndpointStat[];
  rows: ModelCompareRow[];
  durationMs: number;
}

// ---------- 历史对比 ----------
export interface CompareMetric {
  label: string;
  a: number | null;
  b: number | null;
  unit: string;
  higherIsBetter: boolean;
}

export interface CompareResult {
  runA: BenchRunDTO;
  runB: BenchRunDTO;
  metrics: CompareMetric[];
  qualityDetail?: { category: string; a: number; b: number }[];
}

// ---------- 测评任务（生成正式报告的一次完整测评） ----------
export interface AssessmentConfig {
  title: string;
  reportNo: string;
  client: string;
  org: string;
  tester: string;
  reviewer: string;
  environment: string;
  sections: {
    quality: boolean;
    code: boolean;
    perf: boolean;
    capacity: boolean;
    longctx: boolean;
    toolcall: boolean;
    stability: boolean;
  };
  qualityCaseIds: string[];
  qualityMaxTokens: number;
  codeProblemIds: string[];
  codeSamples: number;
  codeMaxTokens: number;
  perfLatencyRounds: number;
  perfMaxTokens: number;
  perfIncludePrefill: boolean;
  perfStressConcurrency: number;
  perfStressRequests: number;
  capacitySteps: number[];
  capacityRequestsPerStep: number;
  capacityMaxTokens: number;
  longctxLengths: number[];
  longctxDepths: number[];
  toolcallCaseIds: string[];
  stabilityPrompts: string[];
  stabilityN: number;
  temperature: number;
}

export interface ReportDTO {
  id: number;
  title: string;
  reportNo: string;
  client: string | null;
  org: string | null;
  tester: string | null;
  reviewer: string | null;
  environment: string | null;
  status: RunStatus;
  progress: number;
  total: number;
  currentStage: string | null;
  config: unknown;
  qualityRunId: number | null;
  codeRunId: number | null;
  perfRunId: number | null;
  capacityRunId: number | null;
  longctxRunId: number | null;
  toolcallRunId: number | null;
  stabilityRunId: number | null;
  conclusion: unknown;
  capabilities: unknown;
  error: string | null;
  createdAt: Date | string;
  finishedAt: Date | string | null;
}

// ---------- 数据库行 DTO（前端展示用） ----------
export interface BenchRunDTO {
  id: number;
  type: RunType;
  name: string;
  status: RunStatus;
  progress: number;
  total: number;
  config: unknown;
  summary: unknown;
  error: string | null;
  createdAt: Date | string;
  finishedAt: Date | string | null;
}

export interface BenchItemDTO {
  id: number;
  runId: number;
  kind: string;
  label: string;
  difficulty: string | null;
  prompt: string | null;
  expected: string | null;
  answer: string | null;
  reasoning: string | null;
  passed: boolean | null;
  gradeDetail: string | null;
  ttftMs: number | null;
  totalMs: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  decodeTps: number | null;
  error: string | null;
  createdAt: Date | string;
}
