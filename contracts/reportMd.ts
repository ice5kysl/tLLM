import type {
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCapabilities,
  PerfSummary,
  QualitySummary,
  StabilitySummary,
  ToolCallSummary,
} from "./types";
import { CODE_PROBLEMS } from "./codeSuite";

export interface ReportMetaLike {
  title: string;
  client: string;
  org: string;
  tester: string;
  reviewer: string;
  environment: string;
  date: string;
  reportNo: string;
  model: string;
}

export interface ConclusionLike {
  overallScore: number;
  overallGrade: string;
  findings: string[];
  suggestions: string[];
  overview: string;
}

function gradeDesc(g: string): string {
  return { "A+": "优秀", A: "良好", B: "合格", C: "基本可用", D: "待改进" }[g] ?? g;
}

function ms(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v >= 10000) return `${(v / 1000).toFixed(1)} s`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)} s`;
  return `${Math.round(v)} ms`;
}

export function buildReportMarkdown(input: {
  meta: ReportMetaLike;
  conclusion: ConclusionLike;
  capabilities: ModelCapabilities | null;
  quality: QualitySummary | null;
  code: CodeSummary | null;
  codeProblemStats?: { name: string; difficulty: string; samples: number; passed: number }[];
  perf: PerfSummary | null;
  capacity: CapacitySummary | null;
  longctx?: LongCtxSummary | null;
  toolcall?: ToolCallSummary | null;
  stability?: StabilitySummary | null;
}): string {
  const { meta, conclusion, capabilities, quality, code, codeProblemStats, perf, capacity, longctx, toolcall, stability } = input;
  const L: string[] = [];
  const push = (...l: string[]) => L.push(...l);

  push(`# ${meta.title}`, "");
  push(`> 报告编号：${meta.reportNo}　|　密级：内部资料`, "");
  push(`| 项目 | 内容 |`, `| --- | --- |`);
  push(`| 被测模型 | ${meta.model} |`);
  push(`| 委托单位 | ${meta.client || "—"} |`);
  push(`| 测评机构 | ${meta.org || "—"} |`);
  push(`| 部署环境 | ${meta.environment} |`);
  push(`| 报告日期 | ${meta.date} |`, "");

  push(`## 摘要`, "");
  push(`**综合得分：${conclusion.overallScore}/100　总体评级：${conclusion.overallGrade}（${gradeDesc(conclusion.overallGrade)}）**`, "");
  push(conclusion.overview, "");
  push(`**主要发现**`, "");
  conclusion.findings.forEach((f, i) => push(`${i + 1}. ${f}`));
  push("", `**改进建议**`, "");
  conclusion.suggestions.forEach((s, i) => push(`${i + 1}. ${s}`));
  push("");

  // 能力画像
  if (capabilities) {
    push(`## 模型能力画像（实测探测）`, "");
    push(`| 能力项 | 是否支持 | 说明 |`, `| --- | :---: | --- |`);
    const rows: [string, boolean, string][] = [
      ["思考链（Thinking）", capabilities.supportsThinking, capabilities.supportsThinking ? (capabilities.thinkingToggleable ? "支持，可控开关" : "支持") : "未检测到"],
      ["工具调用（Tool Calling）", capabilities.supportsToolCall, capabilities.supportsToolCall ? "支持，结构化生成" : "未检测到"],
      ["流式输出", capabilities.supportsStreaming, capabilities.supportsStreaming ? "SSE 流式输出" : "不支持"],
      ["前缀缓存", !!capabilities.prefixCaching, capabilities.prefixCaching ? "已开启" : "未开启"],
    ];
    rows.forEach(([n, ok, d]) => push(`| ${n} | ${ok ? "✅" : "❌"} | ${d} |`));
    push("");
    push(`- 推理服务：${capabilities.serverVersion ?? capabilities.serverType}`);
    push(`- 最大上下文：${capabilities.maxModelLen?.toLocaleString() ?? "未知"} tokens`);
    push(`- 量化信息：${capabilities.quantization}`);
    if (capabilities.kvCacheTokens)
      push(`- KV 缓存容量：约 ${capabilities.kvCacheTokens.toLocaleString()} tokens（${capabilities.kvCacheBlocks} 块），GPU 显存利用率上限 ${capabilities.gpuMemoryUtilization}%`);
    push("");
  }

  if (quality) {
    push(`## 通用能力质量测评`, "");
    push(`综合得分 **${quality.score}/100**，共 ${quality.total} 题通过 ${quality.passed} 题；平均响应 ${ms(quality.avgTotalMs)}，平均解码 ${quality.avgTps} tok/s。`, "");
    push(`| 能力维度 | 通过情况 | 得分 |`, `| --- | :---: | :---: |`);
    quality.categories.forEach((c) => push(`| ${c.label} | ${c.passed}/${c.total} | ${c.score} |`));
    push("");
  }

  if (code) {
    push(`## 代码生成能力测评（真实执行验证）`, "");
    push(
      `pass@1 **${code.pass1}%**${code.samplesPerProblem > 1 ? `，pass@${code.samplesPerProblem} **${code.passk}%**` : ""}；${code.totalProblems} 道题共 ${code.totalSamples} 个样本，通过 ${code.passedSamples} 个。`,
      "",
    );
    push(`| 难度档 | 题目数 | 通过题数 |`, `| --- | :---: | :---: |`);
    code.byDifficulty.forEach((d) => push(`| ${d.difficulty} | ${d.problems} | ${d.solved} |`));
    push("");
    if (codeProblemStats && codeProblemStats.length > 0) {
      push(`**逐题通过情况**`, "");
      push(`| 题目 | 难度 | 样本通过率 | 结论 |`, `| --- | :---: | :---: | :---: |`);
      codeProblemStats.forEach((p) =>
        push(`| ${p.name} | ${p.difficulty} | ${p.passed}/${p.samples} | ${p.passed > 0 ? "通过" : "未通过"} |`),
      );
      push("");
    }
  }

  if (perf?.latency) {
    push(`## 推理性能与效率测评`, "");
    push(`### 延迟与解码速度（${perf.latency.rounds} 轮串行）`, "");
    push(`| 指标 | 平均值 | P50 | P95 |`, `| --- | :---: | :---: | :---: |`);
    push(`| 首 Token 延迟 TTFT | ${ms(perf.latency.avgTtftMs)} | ${ms(perf.latency.p50TtftMs)} | ${ms(perf.latency.p95TtftMs)} |`);
    push(`| 完整响应时间 | ${ms(perf.latency.avgTotalMs)} | ${ms(perf.latency.p50TotalMs)} | ${ms(perf.latency.p95TotalMs)} |`);
    push(`| 解码速度 | ${perf.latency.avgTps} tok/s（${perf.latency.minTps}–${perf.latency.maxTps}） | — | — |`, "");
    if (perf.prefill) {
      push(`### 长文本预填充`, "");
      push(`- 输入长度：${perf.prefill.promptTokens.toLocaleString()} tokens　首 Token 延迟：${ms(perf.prefill.ttftMs)}　预填充速度：**${perf.prefill.prefillTps.toLocaleString()} tok/s**`, "");
    }
    if (perf.stress) {
      push(`### 并发吞吐压测（并发 ${perf.stress.concurrency}）`, "");
      push(`| 指标 | 数值 |`, `| --- | --- |`);
      push(`| 系统总吞吐 | ${perf.stress.throughputTps.toLocaleString()} tok/s |`);
      push(`| 请求速率 | ${perf.stress.qps} req/s |`);
      push(`| 成功率 | ${perf.stress.succeeded}/${perf.stress.requests} |`);
      push(`| 平均 / P50 / P95 延迟 | ${ms(perf.stress.avgLatencyMs)} / ${ms(perf.stress.p50LatencyMs)} / ${ms(perf.stress.p95LatencyMs)} |`);
      push(`| 平均 TTFT | ${ms(perf.stress.avgTtftMs)} |`, "");
    }
  }

  if (capacity) {
    push(`## 并发容量测评`, "");
    push(
      `按并发阶梯加压，**建议最大并发 ${capacity.recommendedConcurrency} 人同时使用**（P95 ≤ ${capacity.latencyThresholdMs / 1000}s、TTFT ≤ ${capacity.ttftThresholdMs / 1000}s 内）；峰值总吞吐 ${capacity.peakThroughputTps} tok/s（并发 ${capacity.peakConcurrency} 档）` +
        (capacity.saturationConcurrency ? `，吞吐饱和拐点在并发 ${capacity.saturationConcurrency}` : "") +
        (capacity.kneeConcurrency ? `，延迟拐点在并发 ${capacity.kneeConcurrency}` : "") + "。",
      "",
    );
    push(`| 并发 | 成功/总数 | 总吞吐 tok/s | QPS | 平均TTFT | P95延迟 | 每用户tok/s |`, `| :---: | :---: | :---: | :---: | :---: | :---: | :---: |`);
    capacity.steps.forEach((s) =>
      push(
        `| ${s.concurrency} | ${s.succeeded}/${s.requests} | ${s.throughputTps} | ${s.qps} | ${(s.avgTtftMs / 1000).toFixed(2)}s | ${(s.p95LatencyMs / 1000).toFixed(1)}s | ${s.avgPerUserTps} |`,
      ),
    );
    push("");
  }

  if (toolcall) {
    push(`## 工具调用能力测评`, "");
    push(`结构化工具调用准确率 **${toolcall.accuracy}%**，共 ${toolcall.total} 题通过 ${toolcall.passed} 题。`, "");
    push(`| 场景分类 | 通过情况 | 准确率 |`, `| --- | :---: | :---: |`);
    toolcall.categories.forEach((c) => push(`| ${c.label} | ${c.passed}/${c.total} | ${c.score}% |`));
    push("");
  }

  if (stability) {
    push(`## 稳定性 / 一致性测评`, "");
    push(
      `同一 Prompt 重复 ${stability.n} 次（temperature=${stability.temperature}），整体一致性 **${stability.overallConsistency}%**，完全一致率 ${stability.exactMatchRate}%，平均相似度 ${stability.avgSimilarity}%。`,
      "",
    );
    push(`| Prompt | 不同答案数 | 完全一致率 | 一致性得分 |`, `| --- | :---: | :---: | :---: |`);
    stability.results.forEach((r) =>
      push(`| ${r.prompt.length > 30 ? r.prompt.slice(0, 30) + "…" : r.prompt} | ${r.distinctAnswers} | ${r.exactMatchRate}% | ${r.consistencyScore} |`),
    );
    push("");
  }

  if (longctx) {
    push(`## 长上下文检索测评（大海捞针）`, "");
    push(
      `检索准确率 **${longctx.accuracy}%**（${longctx.passed}/${longctx.total} 组合命中）` +
        (longctx.maxLenFullyPassed > 0 ? `，全通过最大长度 ${(longctx.maxLenFullyPassed / 1000).toFixed(0)}K tokens` : "") +
        `；平均 TTFT ${ms(longctx.avgTtftMs)}。`,
      "",
    );
    push(`| 组合 | 结果 | 输入 Tokens |`, `| --- | :---: | :---: |`);
    longctx.cells.forEach((c) =>
      push(`| ${(c.contextLen / 1000).toFixed(0)}K · 深度 ${c.depthPct}% | ${c.passed ? "✅ 命中" : "❌ 未命中"} | ${c.promptTokens.toLocaleString()} |`),
    );
    push("");
  }

  push(`---`, "");
  push(`测评人：${meta.tester || "　"}　　审核人：${meta.reviewer || "　"}　　日期：${meta.date}`, "");
  push(`*本报告由 GLM 模型测评平台自动生成，数据来源于云端测评记录。*`);

  return L.join("\n");
}

/** 由明细行计算逐题通过统计 */
export function codeProblemStats(
  items: { kind: string; passed: boolean | null }[],
) {
  return CODE_PROBLEMS.map((p) => {
    const samples = items.filter((i) => i.kind === p.id);
    return {
      name: p.name,
      difficulty: p.difficulty,
      samples: samples.length,
      passed: samples.filter((i) => i.passed).length,
    };
  }).filter((p) => p.samples > 0);
}
