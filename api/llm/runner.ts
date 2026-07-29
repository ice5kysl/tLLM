import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import { QUALITY_SUITE, QUALITY_CATEGORIES } from "@contracts/suite";
import { CODE_PROBLEMS, CODE_DIFFICULTIES } from "@contracts/codeSuite";
import type {
  CodeSummary,
  PerfRunConfig,
  PerfSummary,
  QualityRunConfig,
  QualitySummary,
} from "@contracts/types";
import { chatStream } from "./client";
import { grade } from "./graders";
import { extractPythonCode, runPythonTests } from "./exec";

// ---------- 活跃任务（用于取消与中断恢复） ----------
const activeJobs = new Map<number, { cancelled: boolean }>();

// 僵尸任务最终兜底阈值：24 小时。
// 托管容器可能随时被冻结/回收数分钟到数小时，"5 分钟无心跳"不等于任务死亡。
// 中断 run 的恢复由看门狗（resumeStaleAssessments / 报告 execute 的 resumeRun）负责，
// failed 终态只应由执行器的真实错误产生；这里仅防止极端情况下任务永远卡在 running。
const ZOMBIE_MS = 24 * 3600_000;

export async function markInterruptedRuns() {
  try {
    const db = getDb();
    const stale = await db
      .select({ id: benchRuns.id })
      .from(benchRuns)
      .where(
        and(
          inArray(benchRuns.status, ["pending", "running"]),
          lt(benchRuns.updatedAt, new Date(Date.now() - ZOMBIE_MS)),
        ),
      );
    for (const run of stale) {
      // 豁免：执行器在本进程内存中（含看门狗已认领续跑的）→ 绝不标记失败
      if (activeJobs.has(run.id)) continue;
      await db
        .update(benchRuns)
        .set({ status: "failed", error: "服务重启，测评被中断", finishedAt: new Date() })
        .where(eq(benchRuns.id, run.id));
    }
  } catch (e) {
    console.error("markInterruptedRuns failed:", e);
  }
}

export function requestStop(runId: number) {
  const job = activeJobs.get(runId);
  if (job) job.cancelled = true;
}

export function isJobActive(runId: number) {
  return activeJobs.has(runId);
}

/**
 * 恢复执行一个 running 状态但执行器不在本进程内存的 run（进程重启/分片后）。
 * 执行器内部有幂等护栏，重复 resume 是安全的（若本进程已在跑则直接返回）。
 */
async function resumeFromRow(runId: number, type: string, executor: (runId: number, config: never, job: { cancelled: boolean }) => Promise<void>) {
  if (activeJobs.has(runId)) return;
  const rows = await getDb().select().from(benchRuns).where(eq(benchRuns.id, runId));
  const r = rows[0];
  if (!r || r.status !== "running") return;
  const config = r.config as never;
  const job = { cancelled: false };
  activeJobs.set(runId, job);
  void executor(runId, config, job).catch(async (e) => {
    console.error(`${type} resume failed:`, e);
    await finishRun(runId, "failed", null, String(e));
  });
}

export async function resumeQualityRun(runId: number) {
  const rows = await getDb().select().from(benchRuns).where(eq(benchRuns.id, runId));
  const r = rows[0];
  if (!r || r.type !== "quality") return;
  await resumeFromRow(runId, "quality", (id, cfg, job) => executeQualityRun(id, cfg as QualityRunConfig, (cfg as QualityRunConfig).caseIds, job));
}

export async function resumeCodeRun(runId: number) {
  await resumeFromRow(runId, "code", (id, cfg, job) => executeCodeRun(id, cfg as CodeRunConfig, job));
}

export async function resumePerfRun(runId: number) {
  await resumeFromRow(runId, "perf", (id, cfg, job) => executePerfRun(id, cfg as PerfRunConfig, job));
}

/** 按类型分发 resume（capacity/longctx 等在各自模块实现 resume） */
export async function resumeRun(runId: number) {
  const rows = await getDb().select().from(benchRuns).where(eq(benchRuns.id, runId));
  const t = rows[0]?.type;
  if (t === "quality") await resumeQualityRun(runId);
  else if (t === "code") await resumeCodeRun(runId);
  else if (t === "perf") await resumePerfRun(runId);
}

// ---------- 工具 ----------
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function avg(nums: number[]): number {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

async function updateProgress(runId: number, progress: number) {
  await getDb()
    .update(benchRuns)
    .set({ progress })
    .where(eq(benchRuns.id, runId));
}

async function finishRun(
  runId: number,
  status: "completed" | "failed" | "stopped",
  summary: unknown,
  error?: string,
) {
  await getDb()
    .update(benchRuns)
    .set({
      status,
      summary: summary ?? null,
      error: error ?? null,
      finishedAt: new Date(),
    })
    .where(eq(benchRuns.id, runId));
  activeJobs.delete(runId);
}

/** 简易并发工作池 */
async function runPool<T>(
  items: T[],
  concurrency: number,
  shouldStop: () => boolean,
  worker: (item: T, index: number) => Promise<void>,
) {
  let cursor = 0;
  const lanes = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      while (cursor < items.length && !shouldStop()) {
        const i = cursor++;
        await worker(items[i], i);
      }
    },
  );
  await Promise.all(lanes);
}

// ---------- 质量测评 ----------
export async function startQualityRun(config: QualityRunConfig): Promise<number> {
  const db = getDb();
  const cases = QUALITY_SUITE.filter((c) => config.caseIds.includes(c.id));
  if (cases.length === 0) {
    throw new Error(`没有匹配的题目：传入的 caseIds 与题库不符`);
  }
  const name = `质量测评 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "quality",
    name,
    status: "running",
    total: cases.length,
    progress: 0,
    config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  activeJobs.set(runId, job);
  void executeQualityRun(runId, config, cases.map((c) => c.id), job).catch(
    async (e) => {
      console.error("quality run failed:", e);
      await finishRun(runId, "failed", null, String(e));
    },
  );
  return runId;
}

async function executeQualityRun(
  runId: number,
  config: QualityRunConfig,
  caseIds: string[],
  job: { cancelled: boolean },
) {
  const startedAt = Date.now();
  const db = getDb();
  // 幂等护栏：resume 时跳过已完成的题目（按 label 判重），已插入的记录即视为完成
  const existingLabels = new Set(
    (await db.select({ label: benchItems.label }).from(benchItems).where(eq(benchItems.runId, runId))).map((i) => i.label),
  );
  const cases = QUALITY_SUITE.filter(
    (c) => caseIds.includes(c.id) && !existingLabels.has(`${c.categoryLabel} · ${c.id}`),
  );
  let progress = existingLabels.size;
  if (progress > 0) await updateProgress(runId, progress);

  await runPool(cases, 3, () => job.cancelled, async (qc) => {
    const base = {
      runId,
      kind: qc.category,
      label: `${qc.categoryLabel} · ${qc.id}`,
      difficulty: qc.difficulty,
      prompt: qc.prompt,
      expected: qc.expectedDesc,
    };
    try {
      const m = await chatStream(
        config.endpoint,
        [{ role: "user", content: qc.prompt }],
        { maxTokens: config.maxTokens, temperature: config.temperature },
      );
      const g = grade(qc.grader, m.content);
      await db.insert(benchItems).values({
        ...base,
        answer: m.content || null,
        reasoning: m.reasoning || null,
        passed: g.passed,
        gradeDetail: g.detail,
        ttftMs: m.ttftMs,
        totalMs: m.totalMs,
        promptTokens: m.promptTokens,
        completionTokens: m.completionTokens,
        reasoningTokens: m.reasoningTokens,
        decodeTps: m.decodeTps,
      });
    } catch (e) {
      await db.insert(benchItems).values({
        ...base,
        passed: false,
        gradeDetail: "请求失败",
        error: e instanceof Error ? e.message : String(e),
      });
    }
    progress += 1;
    await updateProgress(runId, progress);
  });

  if (job.cancelled) {
    await finishRun(runId, "stopped", null);
    return;
  }

  // 汇总
  const items = await db
    .select()
    .from(benchItems)
    .where(eq(benchItems.runId, runId));
  const passed = items.filter((i) => i.passed).length;
  const categories = QUALITY_CATEGORIES.map((cat) => {
    const catItems = items.filter((i) => i.kind === cat.key);
    const catPassed = catItems.filter((i) => i.passed).length;
    return {
      key: cat.key,
      label: cat.label,
      total: catItems.length,
      passed: catPassed,
      score: catItems.length
        ? Math.round((catPassed / catItems.length) * 100)
        : 0,
    };
  }).filter((c) => c.total > 0);

  const ttfts = items.map((i) => i.ttftMs).filter((v): v is number => v != null);
  const totals = items
    .map((i) => i.totalMs)
    .filter((v): v is number => v != null);
  const tpss = items
    .map((i) => i.decodeTps)
    .filter((v): v is number => v != null);

  const summary: QualitySummary = {
    total: items.length,
    passed,
    score: items.length ? Math.round((passed / items.length) * 100) : 0,
    categories,
    avgTtftMs: ttfts.length ? Math.round(avg(ttfts)) : null,
    avgTotalMs: totals.length ? Math.round(avg(totals)) : null,
    avgTps: tpss.length ? round1(avg(tpss)) : null,
    totalTokens: items.reduce((a, i) => a + (i.completionTokens ?? 0), 0),
    durationMs: Date.now() - startedAt,
  };
  await finishRun(runId, "completed", summary);
}

// ---------- 代码能力测评（HumanEval 风格：真实执行测试断言） ----------
export interface CodeRunConfig {
  endpoint: QualityRunConfig["endpoint"];
  maxTokens: number;
  temperature: number;
  samples: number; // 每题采样次数（pass@k 的 k）
  problemIds: string[];
}

export async function startCodeRun(config: CodeRunConfig): Promise<number> {
  const db = getDb();
  const problems = CODE_PROBLEMS.filter((p) => config.problemIds.includes(p.id));
  if (problems.length === 0) {
    throw new Error(`没有匹配的题目：传入的 problemIds 与题库不符（有效 ID 形如 code-e1）`);
  }
  const total = problems.length * config.samples;
  const name = `代码测评 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "code",
    name,
    status: "running",
    total,
    progress: 0,
    config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  activeJobs.set(runId, job);
  void executeCodeRun(runId, config, job).catch(async (e) => {
    console.error("code run failed:", e);
    await finishRun(runId, "failed", null, String(e));
  });
  return runId;
}

async function executeCodeRun(
  runId: number,
  config: CodeRunConfig,
  job: { cancelled: boolean },
) {
  const startedAt = Date.now();
  const db = getDb();
  const problems = CODE_PROBLEMS.filter((p) => config.problemIds.includes(p.id));

  // 展开为 题目 × 采样 任务；幂等护栏：跳过已完成的 题×采样 组合
  const existingCodeLabels = new Set(
    (await db.select({ label: benchItems.label }).from(benchItems).where(eq(benchItems.runId, runId))).map((i) => i.label),
  );
  const tasks = problems.flatMap((p) =>
    Array.from({ length: config.samples }, (_, s) => ({ problem: p, sample: s + 1 })),
  ).filter((t) => !existingCodeLabels.has(`${t.problem.name} · 样本 ${t.sample}`));
  let progress = existingCodeLabels.size;
  if (progress > 0) await updateProgress(runId, progress);

  await runPool(tasks, 3, () => job.cancelled, async ({ problem, sample }) => {
    const base = {
      runId,
      kind: problem.id,
      label: `${problem.name} · 样本 ${sample}`,
      difficulty: problem.difficulty,
      prompt: problem.prompt,
      expected: `通过 ${problem.tests.split("\n").length} 个断言测试`,
    };
    try {
      const m = await chatStream(
        config.endpoint,
        [{ role: "user", content: problem.prompt }],
        { maxTokens: config.maxTokens, temperature: config.temperature },
      );
      const code = extractPythonCode(m.content);
      const fname = problem.signature.split("(")[0];
      let passed = false;
      let detail: string;
      let error: string | null = null;
      if (!new RegExp(`def\\s+${fname}\\s*\\(`).test(code)) {
        detail = `未找到函数定义 def ${fname}(...)`;
      } else {
        const r = await runPythonTests(code, problem.tests);
        passed = r.passed;
        detail = r.detail;
        if (!r.passed && r.output) error = r.output;
      }
      await db.insert(benchItems).values({
        ...base,
        answer: m.content || null,
        reasoning: m.reasoning || null,
        passed,
        gradeDetail: detail,
        error,
        ttftMs: m.ttftMs,
        totalMs: m.totalMs,
        promptTokens: m.promptTokens,
        completionTokens: m.completionTokens,
        reasoningTokens: m.reasoningTokens,
        decodeTps: m.decodeTps,
      });
    } catch (e) {
      await db.insert(benchItems).values({
        ...base,
        passed: false,
        gradeDetail: "请求失败",
        error: e instanceof Error ? e.message : String(e),
      });
    }
    progress += 1;
    await updateProgress(runId, progress);
  });

  if (job.cancelled) {
    await finishRun(runId, "stopped", null);
    return;
  }

  // 汇总 pass@1 / pass@k
  const items = await db
    .select()
    .from(benchItems)
    .where(eq(benchItems.runId, runId));
  const passedSamples = items.filter((i) => i.passed).length;
  const byProblem = new Map<string, typeof items>();
  for (const i of items) {
    const arr = byProblem.get(i.kind) ?? [];
    arr.push(i);
    byProblem.set(i.kind, arr);
  }
  const solvedProblems = [...byProblem.values()].filter((arr) =>
    arr.some((i) => i.passed),
  ).length;

  const byDifficulty = CODE_DIFFICULTIES.map((diff) => {
    const probs = problems.filter((p) => p.difficulty === diff);
    const solved = probs.filter((p) =>
      (byProblem.get(p.id) ?? []).some((i) => i.passed),
    ).length;
    return { difficulty: diff, problems: probs.length, solved };
  }).filter((d) => d.problems > 0);

  const ttfts = items.map((i) => i.ttftMs).filter((v): v is number => v != null);
  const tpss = items.map((i) => i.decodeTps).filter((v): v is number => v != null);

  const summary: CodeSummary = {
    totalProblems: problems.length,
    totalSamples: items.length,
    passedSamples,
    pass1: items.length ? Math.round((passedSamples / items.length) * 100) : 0,
    passk: problems.length ? Math.round((solvedProblems / problems.length) * 100) : 0,
    samplesPerProblem: config.samples,
    byDifficulty,
    avgTtftMs: ttfts.length ? Math.round(avg(ttfts)) : null,
    avgTps: tpss.length ? round1(avg(tpss)) : null,
    durationMs: Date.now() - startedAt,
  };
  await finishRun(runId, "completed", summary);
}

// ---------- 性能压测 ----------
const DEFAULT_LATENCY_PROMPT =
  "请用中文写一段约 200 字的短文，介绍人工智能的发展历史。";
const STRESS_PROMPT = "请简要解释什么是机器学习，100 字以内。";

function buildLongPrompt(): string {
  const para =
    "人工智能（Artificial Intelligence）是计算机科学的一个重要分支，旨在研究、开发能够模拟、延伸和扩展人类智能的理论、方法、技术及应用系统。自 1956 年达特茅斯会议以来，人工智能经历了符号主义、连接主义和行为主义等多个发展阶段。近年来，深度学习的突破推动了计算机视觉、自然语言处理、语音识别等领域的飞速发展，大语言模型的出现更是标志着通用人工智能研究进入了新的阶段。人工智能技术已广泛应用于医疗、金融、教育、交通、制造等行业，深刻改变着人类的生产生活方式。";
  return `请阅读以下材料：\n\n${para.repeat(12)}\n\n请用一句话总结以上材料的核心内容。`;
}

export async function startPerfRun(config: PerfRunConfig): Promise<number> {
  const db = getDb();
  const total =
    config.latencyRounds +
    (config.includePrefill ? 1 : 0) +
    (config.stressRequests > 0 ? config.stressRequests : 0);
  const name = `性能压测 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "perf",
    name,
    status: "running",
    total,
    progress: 0,
    config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  activeJobs.set(runId, job);
  void executePerfRun(runId, config, job).catch(async (e) => {
    console.error("perf run failed:", e);
    await finishRun(runId, "failed", null, String(e));
  });
  return runId;
}

async function executePerfRun(
  runId: number,
  config: PerfRunConfig,
  job: { cancelled: boolean },
) {
  const startedAt = Date.now();
  const db = getDb();
  let progress = 0;
  const bump = async () => {
    progress += 1;
    await updateProgress(runId, progress);
  };

  // 阶段一：延迟与解码速度（串行）
  for (let i = 0; i < config.latencyRounds && !job.cancelled; i++) {
    const base = {
      runId,
      kind: "latency",
      label: `延迟测试 · 第 ${i + 1} 轮`,
      prompt: config.latencyPrompt || DEFAULT_LATENCY_PROMPT,
    };
    try {
      const m = await chatStream(
        config.endpoint,
        [{ role: "user", content: base.prompt }],
        { maxTokens: config.maxTokens, temperature: config.temperature },
      );
      await db.insert(benchItems).values({
        ...base,
        answer: m.content || null,
        reasoning: m.reasoning || null,
        ttftMs: m.ttftMs,
        totalMs: m.totalMs,
        promptTokens: m.promptTokens,
        completionTokens: m.completionTokens,
        reasoningTokens: m.reasoningTokens,
        decodeTps: m.decodeTps,
      });
    } catch (e) {
      await db.insert(benchItems).values({
        ...base,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    await bump();
  }

  // 阶段二：长文本预填充
  if (config.includePrefill && !job.cancelled) {
    const base = {
      runId,
      kind: "prefill",
      label: "长文本预填充测试",
      prompt: buildLongPrompt(),
    };
    try {
      const m = await chatStream(
        config.endpoint,
        [{ role: "user", content: base.prompt }],
        { maxTokens: 512, temperature: config.temperature },
      );
      await db.insert(benchItems).values({
        ...base,
        answer: m.content || null,
        ttftMs: m.ttftMs,
        totalMs: m.totalMs,
        promptTokens: m.promptTokens,
        completionTokens: m.completionTokens,
        reasoningTokens: m.reasoningTokens,
        decodeTps: m.decodeTps,
      });
    } catch (e) {
      await db.insert(benchItems).values({
        ...base,
        error: e instanceof Error ? e.message : String(e),
      });
    }
    await bump();
  }

  // 阶段三：并发吞吐压测
  const stressStarted = performance.now();
  if (config.stressRequests > 0 && config.stressConcurrency > 0 && !job.cancelled) {
    const tasks = Array.from({ length: config.stressRequests }, (_, i) => i);
    await runPool(
      tasks,
      config.stressConcurrency,
      () => job.cancelled,
      async (i) => {
        const base = {
          runId,
          kind: "stress",
          label: `并发压测 · 请求 ${i + 1}`,
          prompt: STRESS_PROMPT,
        };
        try {
          const m = await chatStream(
            config.endpoint,
            [{ role: "user", content: STRESS_PROMPT }],
            { maxTokens: Math.min(config.maxTokens, 768), temperature: config.temperature },
          );
          await db.insert(benchItems).values({
            ...base,
            ttftMs: m.ttftMs,
            totalMs: m.totalMs,
            promptTokens: m.promptTokens,
            completionTokens: m.completionTokens,
            reasoningTokens: m.reasoningTokens,
            decodeTps: m.decodeTps,
          });
        } catch (e) {
          await db.insert(benchItems).values({
            ...base,
            error: e instanceof Error ? e.message : String(e),
          });
        }
        await bump();
      },
    );
  }
  const stressWallMs = performance.now() - stressStarted;

  if (job.cancelled) {
    await finishRun(runId, "stopped", null);
    return;
  }

  // 汇总
  const items = await db
    .select()
    .from(benchItems)
    .where(eq(benchItems.runId, runId));

  const latencyItems = items.filter((i) => i.kind === "latency" && !i.error);
  const prefillItem = items.find((i) => i.kind === "prefill" && !i.error);
  const stressItems = items.filter((i) => i.kind === "stress");
  const stressOk = stressItems.filter((i) => !i.error);

  const summary: PerfSummary = {
    latency:
      latencyItems.length > 0
        ? {
            rounds: config.latencyRounds,
            succeeded: latencyItems.length,
            avgTtftMs: Math.round(avg(latencyItems.map((i) => i.ttftMs ?? 0))),
            p50TtftMs: Math.round(
              percentile(latencyItems.map((i) => i.ttftMs ?? 0).sort((a, b) => a - b), 50),
            ),
            p95TtftMs: Math.round(
              percentile(latencyItems.map((i) => i.ttftMs ?? 0).sort((a, b) => a - b), 95),
            ),
            avgTotalMs: Math.round(avg(latencyItems.map((i) => i.totalMs ?? 0))),
            p50TotalMs: Math.round(
              percentile(latencyItems.map((i) => i.totalMs ?? 0).sort((a, b) => a - b), 50),
            ),
            p95TotalMs: Math.round(
              percentile(latencyItems.map((i) => i.totalMs ?? 0).sort((a, b) => a - b), 95),
            ),
            avgTps: round1(avg(latencyItems.map((i) => i.decodeTps ?? 0))),
            minTps: round1(Math.min(...latencyItems.map((i) => i.decodeTps ?? 0))),
            maxTps: round1(Math.max(...latencyItems.map((i) => i.decodeTps ?? 0))),
            avgCompletionTokens: Math.round(
              avg(latencyItems.map((i) => i.completionTokens ?? 0)),
            ),
          }
        : null,
    prefill:
      prefillItem && prefillItem.ttftMs
        ? {
            promptTokens: prefillItem.promptTokens ?? 0,
            ttftMs: Math.round(prefillItem.ttftMs),
            prefillTps: Math.round(
              (prefillItem.promptTokens ?? 0) / (prefillItem.ttftMs / 1000),
            ),
          }
        : null,
    stress:
      stressItems.length > 0
        ? {
            concurrency: config.stressConcurrency,
            requests: stressItems.length,
            succeeded: stressOk.length,
            failed: stressItems.length - stressOk.length,
            wallMs: Math.round(stressWallMs),
            qps: round1(stressOk.length / (stressWallMs / 1000)),
            throughputTps: Math.round(
              stressOk.reduce((a, i) => a + (i.completionTokens ?? 0), 0) /
                (stressWallMs / 1000),
            ),
            totalCompletionTokens: stressOk.reduce(
              (a, i) => a + (i.completionTokens ?? 0),
              0,
            ),
            avgLatencyMs: Math.round(avg(stressOk.map((i) => i.totalMs ?? 0))),
            p50LatencyMs: Math.round(
              percentile(stressOk.map((i) => i.totalMs ?? 0).sort((a, b) => a - b), 50),
            ),
            p95LatencyMs: Math.round(
              percentile(stressOk.map((i) => i.totalMs ?? 0).sort((a, b) => a - b), 95),
            ),
            avgTtftMs: Math.round(avg(stressOk.map((i) => i.ttftMs ?? 0))),
          }
        : null,
    durationMs: Date.now() - startedAt,
  };
  await finishRun(runId, "completed", summary);
}

// ---------- 历史查询 ----------
export async function listRuns() {
  // 惰性清理：基于心跳安全标记僵尸任务（函数本身可重复执行，不会误伤活跃任务）
  await markInterruptedRuns();
  const db = getDb();
  return db.select().from(benchRuns).orderBy(desc(benchRuns.createdAt));
}

export async function getRunWithItems(runId: number) {
  const db = getDb();
  const [run] = await db
    .select()
    .from(benchRuns)
    .where(eq(benchRuns.id, runId));
  if (!run) return null;
  const items = await db
    .select()
    .from(benchItems)
    .where(eq(benchItems.runId, runId));
  return { run, items };
}

export async function deleteRun(runId: number) {
  const db = getDb();
  await db.delete(benchItems).where(eq(benchItems.runId, runId));
  await db.delete(benchRuns).where(eq(benchRuns.id, runId));
}

export async function stopRun(runId: number) {
  requestStop(runId);
  // 若任务不在内存中（如服务重启后），直接标记停止
  if (!isJobActive(runId)) {
    await getDb()
      .update(benchRuns)
      .set({ status: "stopped", finishedAt: new Date() })
      .where(
        and(eq(benchRuns.id, runId), inArray(benchRuns.status, ["pending", "running"])),
      );
  }
}
