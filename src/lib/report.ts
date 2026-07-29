import type { CodeSummary, PerfSummary, QualitySummary } from "@contracts/types";

export interface ReportMeta {
  title: string;
  client: string; // 委托单位（客户）
  model: string;
  environment: string; // 部署环境描述
  org: string; // 测评机构
  tester: string;
  reviewer: string;
  date: string;
  reportNo: string;
}

export interface Conclusion {
  overallScore: number;
  overallGrade: string;
  perfScore: number | null;
  findings: string[];
  suggestions: string[];
  overview: string;
}

export function gradeOf(score: number): string {
  if (score >= 90) return "A+";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  return "D";
}

export const GRADE_DESC: Record<string, string> = {
  "A+": "优秀",
  A: "良好",
  B: "合格",
  C: "基本可用",
  D: "待改进",
};

/** 性能得分：解码速度 50% + 首 Token 延迟 30% + 并发可靠性 20% */
export function perfScoreOf(perf: PerfSummary): number | null {
  if (!perf.latency) return null;
  const tps = perf.latency.avgTps;
  const tpsScore =
    tps >= 50 ? 95 : tps >= 30 ? 85 : tps >= 20 ? 75 : tps >= 10 ? 60 : tps >= 5 ? 45 : 30;
  const ttft = perf.latency.avgTtftMs;
  const ttftScore = ttft < 800 ? 95 : ttft < 2000 ? 85 : ttft < 5000 ? 70 : 50;
  const reliability = perf.stress
    ? perf.stress.requests > 0
      ? (perf.stress.succeeded / perf.stress.requests) * 100
      : 100
    : 100;
  return Math.round(tpsScore * 0.5 + ttftScore * 0.3 + reliability * 0.2);
}

export function buildConclusions(input: {
  quality: QualitySummary | null;
  code: CodeSummary | null;
  perf: PerfSummary | null;
}): Conclusion {
  const { quality, code, perf } = input;
  const findings: string[] = [];
  const suggestions: string[] = [];
  const scores: { score: number; weight: number }[] = [];
  const perfScore = perf ? perfScoreOf(perf) : null;

  // ---------- 质量 ----------
  if (quality) {
    scores.push({ score: quality.score, weight: 0.4 });
    const weak = quality.categories.filter((c) => c.score < 70);
    const strong = quality.categories.filter((c) => c.score >= 90);
    findings.push(
      `质量测评综合得分 ${quality.score}/100（${gradeOf(quality.score)} 级，${GRADE_DESC[gradeOf(quality.score)]}），${quality.total} 项基准题目通过 ${quality.passed} 项。` +
        (strong.length > 0
          ? `其中 ${strong.map((c) => c.label).join("、")} 维度表现优秀（≥90 分）；`
          : "") +
        (weak.length > 0
          ? `${weak.map((c) => `${c.label}（${c.score} 分）`).join("、")} 得分相对偏低。`
          : "各能力维度得分均衡。"),
    );
    if (weak.length > 0) {
      suggestions.push(
        `针对 ${weak.map((c) => c.label).join("、")} 等相对薄弱维度，建议在业务落地时辅以提示词工程优化或领域数据微调，并在关键场景增加人工复核环节。`,
      );
    }
  }

  // ---------- 代码 ----------
  if (code) {
    scores.push({ score: code.pass1, weight: 0.3 });
    const weakDiff = code.byDifficulty.filter((d) => d.problems > 0 && d.solved < d.problems);
    findings.push(
      `代码能力测评 pass@1 为 ${code.pass1}%（${GRADE_DESC[gradeOf(code.pass1)]}），` +
        (code.samplesPerProblem > 1 ? `pass@${code.samplesPerProblem} 为 ${code.passk}%；` : "") +
        `${code.totalProblems} 道编程题（含真实代码执行验证）共 ${code.totalSamples} 个样本，通过 ${code.passedSamples} 个。` +
        (weakDiff.length > 0
          ? `未全部通过的难度档：${weakDiff.map((d) => `${d.difficulty}（${d.solved}/${d.problems}）`).join("、")}。`
          : "各难度档题目全部通过。"),
    );
    if (code.pass1 < 80) {
      suggestions.push(
        "代码生成正确率尚有提升空间，建议在代码辅助场景采用「生成 + 自动化测试校验」的人机协同流程，避免未经执行验证的代码直接进入生产。",
      );
    }
  }

  // ---------- 性能 ----------
  if (perf?.latency) {
    scores.push({ score: perfScore!, weight: 0.3 });
    const l = perf.latency;
    findings.push(
      `性能测评：平均首 Token 延迟（TTFT）${l.avgTtftMs}ms（P95 ${l.p95TtftMs}ms），平均解码速度 ${l.avgTps} tok/s（区间 ${l.minTps}–${l.maxTps}）。` +
        (perf.prefill
          ? `长文本预填充速度约 ${perf.prefill.prefillTps} tok/s（${perf.prefill.promptTokens} tokens 输入）。`
          : "") +
        (perf.stress
          ? `${perf.stress.concurrency} 并发下总吞吐 ${perf.stress.throughputTps} tok/s，请求成功率 ${Math.round((perf.stress.succeeded / Math.max(1, perf.stress.requests)) * 100)}%。`
          : ""),
    );
    if (l.avgTps < 20) {
      suggestions.push(
        "当前解码速度偏低，可能影响长文本场景的交互体验，建议评估提升部署算力（如增加 GPU、开启张量并行）或采用量化版本以提升吞吐。",
      );
    }
    if (l.avgTtftMs > 2000) {
      suggestions.push(
        "首 Token 延迟偏高，建议开启 KV Cache 复用、Chunked Prefill 等推理优化，或缩短系统提示词长度以降低预填充耗时。",
      );
    }
    if (perf.stress && perf.stress.failed > 0) {
      suggestions.push(
        `并发压测中出现 ${perf.stress.failed} 个失败请求，建议核查服务超时配置与并发上限（max-num-seqs），并按业务峰值预留冗余容量。`,
      );
    }
  }

  if (suggestions.length === 0) {
    suggestions.push(
      "各项指标整体表现良好，建议按季度或在模型/推理框架升级后定期复测，持续跟踪质量与性能基线的变化。",
    );
  }

  const totalWeight = scores.reduce((a, s) => a + s.weight, 0);
  const overallScore = scores.length
    ? Math.round(scores.reduce((a, s) => a + (s.score * s.weight) / totalWeight, 0))
    : 0;
  const overallGrade = gradeOf(overallScore);

  const sectionNames = [
    quality ? "通用能力质量" : null,
    code ? "代码生成能力" : null,
    perf?.latency ? "推理性能与效率" : null,
  ].filter(Boolean);

  const overview =
    `本次测评围绕 ${sectionNames.join("、")} ${sectionNames.length} 个方面对被测模型进行了系统性评估。` +
    `综合评定：${overallScore}/100 分，总体评级 ${overallGrade}（${GRADE_DESC[overallGrade]}）。` +
    (overallScore >= 80
      ? "被测模型整体表现良好，具备在相关业务场景中部署应用的能力。"
      : overallScore >= 60
        ? "被测模型基本具备业务可用性，建议结合上述薄弱环节的改进建议后投入应用。"
        : "被测模型当前水平与生产要求存在差距，建议完成针对性优化并复测后再行评估。");

  return { overallScore, overallGrade, perfScore, findings, suggestions, overview };
}

export function defaultReportNo(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `LLM-EVAL-${ymd}-${String(Math.floor(Math.random() * 900) + 100)}`;
}
