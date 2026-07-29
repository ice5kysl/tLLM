import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type {
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCapabilities,
  PerfSummary,
  QualitySummary,
  StabilitySummary,
  ToolCallSummary,
} from "@contracts/types";
import type { ReportMetaLike, ConclusionLike } from "@contracts/reportMd";

const GRADE_DESC: Record<string, string> = {
  "A+": "优秀", A: "良好", B: "合格", C: "基本可用", D: "待改进",
};

function ms(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v >= 10000) return `${(v / 1000).toFixed(1)} s`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)} s`;
  return `${Math.round(v)} ms`;
}

const FONT = "宋体";
const HFONT = "黑体";

function p(text: string, opts: { bold?: boolean; size?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; spaceAfter?: number } = {}) {
  return new Paragraph({
    alignment: opts.align,
    spacing: { after: opts.spaceAfter ?? 120, line: 320 },
    children: [
      new TextRun({ text, bold: opts.bold, font: FONT, size: opts.size ?? 21 }),
    ],
  });
}

function h1(text: string) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 320, after: 160 },
    children: [new TextRun({ text, bold: true, font: HFONT, size: 30, color: "1a1a2e" })],
  });
}

function h2(text: string) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 120 },
    children: [new TextRun({ text, bold: true, font: HFONT, size: 24, color: "1a1a2e" })],
  });
}

function tbl(rows: string[][], header = true): Table {
  const cellBorders = {
    top: { style: BorderStyle.SINGLE, size: 1, color: "999999" },
    bottom: { style: BorderStyle.SINGLE, size: 1, color: "999999" },
    left: { style: BorderStyle.SINGLE, size: 1, color: "999999" },
    right: { style: BorderStyle.SINGLE, size: 1, color: "999999" },
  };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (cells, ri) =>
        new TableRow({
          children: cells.map(
            (c) =>
              new TableCell({
                borders: cellBorders,
                shading: header && ri === 0 ? { fill: "f0f0f5" } : undefined,
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: c, bold: header && ri === 0, font: FONT, size: 20 }),
                    ],
                  }),
                ],
              }),
          ),
        }),
    ),
  });
}

export async function buildReportDocx(input: {
  meta: ReportMetaLike;
  conclusion: ConclusionLike;
  capabilities: ModelCapabilities | null;
  quality: QualitySummary | null;
  code: CodeSummary | null;
  codeProblemStats: { name: string; difficulty: string; samples: number; passed: number }[];
  perf: PerfSummary | null;
  capacity: CapacitySummary | null;
  longctx?: LongCtxSummary | null;
  toolcall?: ToolCallSummary | null;
  stability?: StabilitySummary | null;
}): Promise<Buffer> {
  const { meta, conclusion, capabilities, quality, code, codeProblemStats, perf, capacity, longctx, toolcall, stability } = input;
  const children: (Paragraph | Table)[] = [];

  // 封面标题
  children.push(
    new Paragraph({ spacing: { before: 1200 } }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "大语言模型综合测评报告", font: HFONT, size: 28, color: "666666" })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 480 },
      children: [new TextRun({ text: meta.title, bold: true, font: HFONT, size: 44 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 1600 },
      children: [new TextRun({ text: `被测模型：${meta.model}`, font: HFONT, size: 26 })],
    }),
    tbl([
      ["委托单位", meta.client || "—"],
      ["测评机构", meta.org || "—"],
      ["报告编号", meta.reportNo],
      ["报告日期", meta.date],
    ], false),
  );

  // 摘要
  children.push(
    h1("摘　要"),
    p(`综合得分：${conclusion.overallScore}/100　总体评级：${conclusion.overallGrade}（${GRADE_DESC[conclusion.overallGrade] ?? ""}）`, { bold: true, size: 24 }),
    p(conclusion.overview),
    h2("主要发现"),
  );
  conclusion.findings.forEach((f, i) => children.push(p(`${i + 1}. ${f}`)));
  children.push(h2("改进建议"));
  conclusion.suggestions.forEach((s, i) => children.push(p(`${i + 1}. ${s}`)));

  // 能力画像
  if (capabilities) {
    children.push(h1("一、模型能力画像（实测探测）"));
    children.push(
      tbl([
        ["能力项", "是否支持", "说明"],
        ["思考链（Thinking）", capabilities.supportsThinking ? "支持" : "不支持", capabilities.supportsThinking ? (capabilities.thinkingToggleable ? "可控开关" : "支持") : "未检测到"],
        ["工具调用（Tool Calling）", capabilities.supportsToolCall ? "支持" : "不支持", capabilities.supportsToolCall ? "结构化生成" : "未检测到"],
        ["流式输出", capabilities.supportsStreaming ? "支持" : "不支持", capabilities.supportsStreaming ? "SSE 流式" : "不支持"],
        ["前缀缓存", capabilities.prefixCaching ? "支持" : "不支持", capabilities.prefixCaching ? "已开启" : "未开启"],
      ]),
      p(`推理服务：${capabilities.serverVersion ?? capabilities.serverType}；最大上下文：${capabilities.maxModelLen?.toLocaleString() ?? "未知"} tokens；量化信息：${capabilities.quantization}`, { spaceAfter: 60 }),
    );
    if (capabilities.kvCacheTokens)
      children.push(p(`KV 缓存容量：约 ${capabilities.kvCacheTokens.toLocaleString()} tokens（${capabilities.kvCacheBlocks} 块），GPU 显存利用率上限 ${capabilities.gpuMemoryUtilization}%`));
  }

  let sectionNo = capabilities ? 2 : 1;
  if (quality) {
    children.push(h1(`${sectionNo++}、通用能力质量测评`));
    children.push(p(`综合得分 ${quality.score}/100，共 ${quality.total} 题通过 ${quality.passed} 题；平均响应 ${ms(quality.avgTotalMs)}，平均解码 ${quality.avgTps} tok/s。`));
    children.push(
      tbl([["能力维度", "通过情况", "得分"], ...quality.categories.map((c) => [c.label, `${c.passed}/${c.total}`, String(c.score)])]),
    );
  }
  if (code) {
    children.push(h1(`${sectionNo++}、代码生成能力测评（真实执行验证）`));
    children.push(
      p(`pass@1 ${code.pass1}%${code.samplesPerProblem > 1 ? `，pass@${code.samplesPerProblem} ${code.passk}%` : ""}；${code.totalProblems} 道题共 ${code.totalSamples} 个样本，通过 ${code.passedSamples} 个。`),
      tbl([["难度档", "题目数", "通过题数"], ...code.byDifficulty.map((d) => [d.difficulty, String(d.problems), String(d.solved)])]),
    );
    if (codeProblemStats.length > 0) {
      children.push(h2("逐题通过情况"));
      children.push(
        tbl([["题目", "难度", "样本通过率", "结论"], ...codeProblemStats.map((x) => [x.name, x.difficulty, `${x.passed}/${x.samples}`, x.passed > 0 ? "通过" : "未通过"])]),
      );
    }
  }
  if (perf?.latency) {
    children.push(h1(`${sectionNo++}、推理性能与效率测评`));
    children.push(
      tbl([
        ["指标", "平均值", "P50", "P95"],
        ["首 Token 延迟 TTFT", ms(perf.latency.avgTtftMs), ms(perf.latency.p50TtftMs), ms(perf.latency.p95TtftMs)],
        ["完整响应时间", ms(perf.latency.avgTotalMs), ms(perf.latency.p50TotalMs), ms(perf.latency.p95TotalMs)],
        ["解码速度", `${perf.latency.avgTps} tok/s`, `${perf.latency.minTps}`, `${perf.latency.maxTps}`],
      ]),
    );
    if (perf.prefill)
      children.push(p(`长文本预填充：输入 ${perf.prefill.promptTokens.toLocaleString()} tokens，TTFT ${ms(perf.prefill.ttftMs)}，预填充速度 ${perf.prefill.prefillTps.toLocaleString()} tok/s。`));
    if (perf.stress) {
      children.push(h2(`并发吞吐压测（并发 ${perf.stress.concurrency}）`));
      children.push(
        tbl([
          ["指标", "数值"],
          ["系统总吞吐", `${perf.stress.throughputTps.toLocaleString()} tok/s`],
          ["请求速率", `${perf.stress.qps} req/s`],
          ["成功率", `${perf.stress.succeeded}/${perf.stress.requests}`],
          ["平均/P50/P95 延迟", `${ms(perf.stress.avgLatencyMs)} / ${ms(perf.stress.p50LatencyMs)} / ${ms(perf.stress.p95LatencyMs)}`],
        ]),
      );
    }
  }
  if (capacity) {
    children.push(h1(`${sectionNo++}、并发容量测评`));
    children.push(
      p(`建议最大并发 ${capacity.recommendedConcurrency} 人同时使用（P95 ≤ ${capacity.latencyThresholdMs / 1000}s、TTFT ≤ ${capacity.ttftThresholdMs / 1000}s 内）；峰值总吞吐 ${capacity.peakThroughputTps} tok/s（并发 ${capacity.peakConcurrency} 档）${capacity.saturationConcurrency ? `，吞吐饱和拐点在并发 ${capacity.saturationConcurrency}` : ""}${capacity.kneeConcurrency ? `，延迟拐点在并发 ${capacity.kneeConcurrency}` : ""}。`),
      tbl([
        ["并发", "成功/总数", "总吞吐 tok/s", "QPS", "平均TTFT", "P95延迟", "每用户tok/s"],
        ...capacity.steps.map((s) => [
          String(s.concurrency),
          `${s.succeeded}/${s.requests}`,
          String(s.throughputTps),
          String(s.qps),
          `${(s.avgTtftMs / 1000).toFixed(2)}s`,
          `${(s.p95LatencyMs / 1000).toFixed(1)}s`,
          String(s.avgPerUserTps),
        ]),
      ]),
    );
  }

  if (toolcall) {
    children.push(h1(`${sectionNo++}、工具调用能力测评`));
    children.push(
      p(`结构化工具调用准确率 ${toolcall.accuracy}%，共 ${toolcall.total} 题通过 ${toolcall.passed} 题。`),
      tbl([
        ["场景分类", "通过情况", "准确率"],
        ...toolcall.categories.map((c) => [c.label, `${c.passed}/${c.total}`, `${c.score}%`]),
      ]),
    );
  }
  if (stability) {
    children.push(h1(`${sectionNo++}、稳定性 / 一致性测评`));
    children.push(
      p(`同一 Prompt 重复 ${stability.n} 次（temperature=${stability.temperature}），整体一致性 ${stability.overallConsistency}%，完全一致率 ${stability.exactMatchRate}%，平均相似度 ${stability.avgSimilarity}%。`),
      tbl([
        ["Prompt", "不同答案数", "完全一致率", "一致性得分"],
        ...stability.results.map((r) => [
          r.prompt.length > 30 ? r.prompt.slice(0, 30) + "…" : r.prompt,
          String(r.distinctAnswers),
          `${r.exactMatchRate}%`,
          String(r.consistencyScore),
        ]),
      ]),
    );
  }
  if (longctx) {
    children.push(h1(`${sectionNo++}、长上下文检索测评（大海捞针）`));
    children.push(
      p(`检索准确率 ${longctx.accuracy}%（${longctx.passed}/${longctx.total} 组合命中）${longctx.maxLenFullyPassed > 0 ? `，全通过最大长度 ${(longctx.maxLenFullyPassed / 1000).toFixed(0)}K tokens` : ""}。`),
      tbl([
        ["组合", "结果", "输入 Tokens"],
        ...longctx.cells.map((c) => [
          `${(c.contextLen / 1000).toFixed(0)}K · 深度 ${c.depthPct}%`,
          c.passed ? "命中" : "未命中",
          c.promptTokens.toLocaleString(),
        ]),
      ]),
    );
  }

  children.push(
    new Paragraph({ spacing: { before: 800 } }),
    p(`测评人：${meta.tester || "　"}　　审核人：${meta.reviewer || "　"}　　日期：${meta.date}`),
    p("本报告由 GLM 模型测评平台自动生成，数据来源于云端测评记录。", { size: 18, align: AlignmentType.CENTER }),
  );

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  return Packer.toBuffer(doc);
}
