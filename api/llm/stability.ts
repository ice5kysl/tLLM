import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import type { EndpointConfig } from "@contracts/types";
import { chatStream } from "./client";

const jobs = new Map<number, { cancelled: boolean }>();
export function requestStabilityStop(id: number) {
  const j = jobs.get(id);
  if (j) j.cancelled = true;
}

/** 归一化文本：去空白、统一小写、去标点差异 */
function norm(s: string): string {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** 基于字符 bigram 的 Dice 相似度（0-1），对中文友好 */
function similarity(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) grams.set(x.slice(i, i + 2), (grams.get(x.slice(i, i + 2)) ?? 0) + 1);
  let overlap = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const g = y.slice(i, i + 2);
    const c = grams.get(g) ?? 0;
    if (c > 0) { overlap++; grams.set(g, c - 1); }
  }
  return (2 * overlap) / (x.length - 1 + y.length - 1);
}

export interface StabilityPromptResult {
  prompt: string;
  samples: { answer: string; totalMs: number; completionTokens: number }[];
  exactMatchRate: number; // 完全一致占比
  avgSimilarity: number; // 两两平均相似度 0-1
  distinctAnswers: number; // 不同答案数（按相似度<0.98 视为不同）
  consistencyScore: number; // 0-100
}

export interface StabilitySummary {
  n: number;
  temperature: number;
  promptCount: number;
  overallConsistency: number; // 0-100 所有 prompt 平均
  exactMatchRate: number; // 所有样本完全一致的比例
  avgSimilarity: number; // 0-1
  results: StabilityPromptResult[];
  durationMs: number;
}

export interface StabilityRunConfig {
  endpoint: EndpointConfig;
  prompts: string[];
  n: number;
  temperature: number;
  maxTokens: number;
}

export async function startStabilityRun(config: StabilityRunConfig): Promise<number> {
  const db = getDb();
  const total = config.prompts.length * config.n;
  const name = `稳定性测评 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "stability",
    name, status: "running", total, progress: 0, config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  jobs.set(runId, job);
  void execute(runId, config, job).catch(async (e) => {
    await db.update(benchRuns).set({ status: "failed", error: String(e), finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
  });
  return runId;
}

export async function resumeStabilityRun(runId: number) {
  if (jobs.has(runId)) return;
  const db = getDb();
  const rows = await db.select().from(benchRuns).where(eq(benchRuns.id, runId));
  const r = rows[0];
  if (!r || r.status !== "running" || r.type !== "stability") return;
  const config = r.config as StabilityRunConfig;
  const job = { cancelled: false };
  jobs.set(runId, job);
  void execute(runId, config, job).catch(async (e) => {
    await db.update(benchRuns).set({ status: "failed", error: String(e), finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
  });
}

async function execute(runId: number, config: StabilityRunConfig, job: { cancelled: boolean }) {
  const db = getDb();
  const startedAt = Date.now();
  // 幂等护栏：resume 时从 DB 重建已完成样本，跳过已完成的样本
  const existing = await db.select().from(benchItems).where(eq(benchItems.runId, runId));
  const doneLabels = new Set(existing.map((i) => i.label));
  let progress = doneLabels.size;
  if (progress > 0) await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
  const results: StabilityPromptResult[] = [];

  for (let pi = 0; pi < config.prompts.length; pi++) {
    if (job.cancelled) break;
    const prompt = config.prompts[pi];
    // 先取已完成的样本（resume 场景）
    const samples: StabilityPromptResult["samples"] = existing
      .filter((i) => i.kind === `p${pi}` && i.answer != null)
      .map((i) => ({ answer: i.answer ?? "", totalMs: i.totalMs ?? 0, completionTokens: i.completionTokens ?? 0 }));
    for (let s = 0; s < config.n; s++) {
      if (job.cancelled) break;
      if (doneLabels.has(`Prompt ${pi + 1} · 样本 ${s + 1}`)) continue; // 已完成，跳过
      const base = {
        runId, kind: `p${pi}`, label: `Prompt ${pi + 1} · 样本 ${s + 1}`, prompt,
      };
      try {
        const m = await chatStream(config.endpoint, [{ role: "user", content: prompt }], {
          maxTokens: config.maxTokens, temperature: config.temperature,
        });
        samples.push({ answer: m.content, totalMs: m.totalMs, completionTokens: m.completionTokens });
        await db.insert(benchItems).values({
          ...base, answer: m.content || null, totalMs: m.totalMs,
          completionTokens: m.completionTokens, decodeTps: m.decodeTps, ttftMs: m.ttftMs,
        });
      } catch (e) {
        await db.insert(benchItems).values({ ...base, error: e instanceof Error ? e.message : String(e) });
      }
      progress += 1;
      await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
    }
    if (samples.length < 2) continue;

    // 两两相似度
    let simSum = 0, simCount = 0, exact = 0;
    const normed = samples.map((s) => norm(s.answer));
    for (let i = 0; i < samples.length; i++) {
      for (let j = i + 1; j < samples.length; j++) {
        const sim = similarity(samples[i].answer, samples[j].answer);
        simSum += sim; simCount++;
        if (normed[i] === normed[j]) exact++;
      }
    }
    const avgSim = simCount ? simSum / simCount : 1;
    const pairCount = (samples.length * (samples.length - 1)) / 2;
    const exactRate = pairCount ? exact / pairCount : 1;
    // 聚类：相似度>=0.98 视为同一答案
    const clusters: number[] = samples.map(() => -1);
    let clusterCount = 0;
    for (let i = 0; i < samples.length; i++) {
      if (clusters[i] >= 0) continue;
      clusters[i] = clusterCount;
      for (let j = i + 1; j < samples.length; j++) {
        if (clusters[j] < 0 && similarity(samples[i].answer, samples[j].answer) >= 0.98) clusters[j] = clusterCount;
      }
      clusterCount++;
    }
    results.push({
      prompt, samples,
      exactMatchRate: Math.round(exactRate * 100),
      avgSimilarity: Math.round(avgSim * 1000) / 10, // 百分数，保留 1 位小数
      distinctAnswers: clusterCount,
      consistencyScore: Math.round(avgSim * 100),
    });
  }

  if (job.cancelled) {
    await db.update(benchRuns).set({ status: "stopped", finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
    return;
  }

  const allSims = results.map((r) => r.avgSimilarity); // 已是百分数
  const allExact = results.map((r) => r.exactMatchRate);
  const summary: StabilitySummary = {
    n: config.n,
    temperature: config.temperature,
    promptCount: results.length,
    overallConsistency: results.length ? Math.round(allSims.reduce((a, b) => a + b, 0) / results.length) : 0,
    exactMatchRate: results.length ? Math.round(allExact.reduce((a, b) => a + b, 0) / results.length) : 0,
    avgSimilarity: results.length ? Math.round((allSims.reduce((a, b) => a + b, 0) / results.length) * 10) / 10 : 0,
    results,
    durationMs: Date.now() - startedAt,
  };
  await db.update(benchRuns).set({ status: "completed", summary: summary as never, finishedAt: new Date() }).where(eq(benchRuns.id, runId));
  jobs.delete(runId);
}
