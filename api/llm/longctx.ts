import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import type { EndpointConfig, LongCtxSummary, LongCtxCell } from "@contracts/types";
import { buildLongCtxCases, buildPrompt } from "@contracts/longctxSuite";
import { chatStream } from "./client";

const jobs = new Map<number, { cancelled: boolean }>();
export function requestLongCtxStop(id: number) {
  const j = jobs.get(id);
  if (j) j.cancelled = true;
}

export interface LongCtxRunConfig {
  endpoint: EndpointConfig;
  lengths: number[];
  depths: number[];
  maxTokens: number;
  temperature: number;
}

export async function startLongCtxRun(config: LongCtxRunConfig): Promise<number> {
  const db = getDb();
  const cases = buildLongCtxCases({ lengths: config.lengths, depths: config.depths });
  const name = `长上下文测评 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "longctx",
    name,
    status: "running",
    total: cases.length,
    progress: 0,
    config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  jobs.set(runId, job);
  void execute(runId, config, cases, job).catch(async (e) => {
    console.error("longctx run failed:", e);
    await db
      .update(benchRuns)
      .set({ status: "failed", error: String(e), finishedAt: new Date() })
      .where(eq(benchRuns.id, runId));
    jobs.delete(runId);
  });
  return runId;
}

async function execute(
  runId: number,
  config: LongCtxRunConfig,
  cases: ReturnType<typeof buildLongCtxCases>,
  job: { cancelled: boolean },
) {
  const db = getDb();
  const startedAt = Date.now();
  let progress = 0;

  for (const c of cases) {
    if (job.cancelled) break;
    const prompt = buildPrompt(c);
    const base = {
      runId,
      kind: `${c.contextLen}`,
      label: `${(c.contextLen / 1000).toFixed(0)}K · 深度 ${c.depthPct}%`,
      difficulty: `深度${c.depthPct}%`,
      prompt: `（上下文 ${(c.contextLen / 1000).toFixed(0)}K 字符，针埋于 ${c.depthPct}% 深度）${c.question}`,
      expected: c.keyword,
    };
    try {
      const m = await chatStream(config.endpoint, [{ role: "user", content: prompt }], {
        maxTokens: config.maxTokens,
        temperature: config.temperature,
      });
      const passed = m.content.replace(/\s+/g, "").includes(c.keyword.replace(/\s+/g, ""));
      await db.insert(benchItems).values({
        ...base,
        answer: m.content || null,
        reasoning: m.reasoning || null,
        passed,
        gradeDetail: passed ? `命中「${c.keyword}」` : `未命中「${c.keyword}」`,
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
    await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
  }

  if (job.cancelled) {
    await db.update(benchRuns).set({ status: "stopped", finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
    return;
  }

  const items = await db.select().from(benchItems).where(eq(benchItems.runId, runId));
  const cells: LongCtxCell[] = items.map((i) => {
    const depth = parseInt((i.difficulty ?? "").replace("深度", "").replace("%", ""), 10) || 0;
    return {
      contextLen: parseInt(i.kind, 10),
      depthPct: depth,
      passed: !!i.passed,
      ttftMs: i.ttftMs,
      promptTokens: i.promptTokens ?? 0,
    };
  });
  const passed = cells.filter((c) => c.passed).length;

  const group = (key: (c: LongCtxCell) => number) => {
    const m = new Map<number, { total: number; passed: number }>();
    for (const c of cells) {
      const k = key(c);
      const cur = m.get(k) ?? { total: 0, passed: 0 };
      cur.total++;
      if (c.passed) cur.passed++;
      m.set(k, cur);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  };
  const byLength = group((c) => c.contextLen).map(([length, v]) => ({
    length, total: v.total, passed: v.passed, acc: Math.round((v.passed / v.total) * 100),
  }));
  const byDepth = group((c) => c.depthPct).map(([depth, v]) => ({
    depth, total: v.total, passed: v.passed, acc: Math.round((v.passed / v.total) * 100),
  }));
  const fullPassedLens = byLength.filter((l) => l.acc === 100).map((l) => l.length);
  const ttfts = cells.map((c) => c.ttftMs).filter((v): v is number => v != null);

  const summary: LongCtxSummary = {
    total: cells.length,
    passed,
    accuracy: cells.length ? Math.round((passed / cells.length) * 100) : 0,
    cells,
    byLength,
    byDepth,
    maxLenFullyPassed: fullPassedLens.length ? Math.max(...fullPassedLens) : 0,
    avgTtftMs: ttfts.length ? Math.round(ttfts.reduce((a, b) => a + b, 0) / ttfts.length) : null,
    durationMs: Date.now() - startedAt,
  };
  await db.update(benchRuns).set({ status: "completed", summary: summary as never, finishedAt: new Date() }).where(eq(benchRuns.id, runId));
  jobs.delete(runId);
}
