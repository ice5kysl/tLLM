import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import type { CapacityStep, CapacitySummary, EndpointConfig } from "@contracts/types";
import { chatStream } from "./client";

const jobs = new Map<number, { cancelled: boolean }>();

export function requestCapacityStop(runId: number) {
  jobs.get(runId)!.cancelled = true;
}
export function hasCapacityJob(runId: number) {
  return jobs.has(runId);
}

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

export interface CapacityRunConfig {
  endpoint: EndpointConfig;
  steps: number[]; // 并发阶梯
  requestsPerStep: number;
  maxTokens: number;
  temperature: number;
  prompt: string;
  ttftThresholdMs: number;
  latencyThresholdMs: number;
  maxErrorRatePct: number;
}

export async function startCapacityRun(config: CapacityRunConfig): Promise<number> {
  const db = getDb();
  const total = config.steps.length * config.requestsPerStep;
  const name = `容量压测 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "capacity",
    name,
    status: "running",
    total,
    progress: 0,
    config,
  });
  const runId = res.insertId;
  const job = { cancelled: false };
  jobs.set(runId, job);
  void execute(runId, config, job).catch(async (e) => {
    console.error("capacity run failed:", e);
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
  config: CapacityRunConfig,
  job: { cancelled: boolean },
) {
  const db = getDb();
  const startedAt = Date.now();
  let progress = 0;
  const steps: CapacityStep[] = [];
  let stopEarlyReason: string | null = null;

  for (const concurrency of config.steps) {
    if (job.cancelled) break;

    const wallStart = performance.now();
    let cursor = 0;
    const results: { ok: boolean; ttft: number; total: number; tokens: number; tps: number }[] = [];

    const lanes = Array.from(
      { length: Math.min(concurrency, config.requestsPerStep) },
      async () => {
        while (cursor < config.requestsPerStep && !job.cancelled) {
          const i = cursor++;
          try {
            const m = await chatStream(
              config.endpoint,
              [{ role: "user", content: config.prompt }],
              { maxTokens: config.maxTokens, temperature: config.temperature },
            );
            results.push({
              ok: true,
              ttft: m.ttftMs ?? 0,
              total: m.totalMs,
              tokens: m.completionTokens,
              tps: m.decodeTps ?? 0,
            });
            await db.insert(benchItems).values({
              runId,
              kind: `c${concurrency}`,
              label: `并发 ${concurrency} · 请求 ${i + 1}`,
              prompt: config.prompt,
              ttftMs: m.ttftMs,
              totalMs: m.totalMs,
              completionTokens: m.completionTokens,
              decodeTps: m.decodeTps,
            });
          } catch (e) {
            results.push({ ok: false, ttft: 0, total: 0, tokens: 0, tps: 0 });
            await db.insert(benchItems).values({
              runId,
              kind: `c${concurrency}`,
              label: `并发 ${concurrency} · 请求 ${i + 1}`,
              prompt: config.prompt,
              error: e instanceof Error ? e.message : String(e),
            });
          }
          progress += 1;
          await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
        }
      },
    );
    await Promise.all(lanes);
    const wallMs = performance.now() - wallStart;

    const ok = results.filter((r) => r.ok);
    const step: CapacityStep = {
      concurrency,
      requests: results.length,
      succeeded: ok.length,
      failed: results.length - ok.length,
      wallMs: Math.round(wallMs),
      qps: round1(ok.length / (wallMs / 1000)),
      throughputTps: Math.round(ok.reduce((a, r) => a + r.tokens, 0) / (wallMs / 1000)),
      avgTtftMs: Math.round(avg(ok.map((r) => r.ttft))),
      p50TtftMs: Math.round(percentile(ok.map((r) => r.ttft).sort((a, b) => a - b), 50)),
      avgLatencyMs: Math.round(avg(ok.map((r) => r.total))),
      p50LatencyMs: Math.round(percentile(ok.map((r) => r.total).sort((a, b) => a - b), 50)),
      p95LatencyMs: Math.round(percentile(ok.map((r) => r.total).sort((a, b) => a - b), 95)),
      avgPerUserTps: round1(avg(ok.map((r) => r.tps))),
      totalCompletionTokens: ok.reduce((a, r) => a + r.tokens, 0),
    };
    steps.push(step);

    // 早停：错误率超阈值
    const errRate = (step.failed / Math.max(1, step.requests)) * 100;
    if (errRate > config.maxErrorRatePct) {
      stopEarlyReason = `并发 ${concurrency} 档错误率 ${Math.round(errRate)}% 超过阈值 ${config.maxErrorRatePct}%，已停止后续档位`;
      break;
    }
    // 早停：吞吐已饱和且延迟严重恶化（相对第一档 P95 翻倍以上且吞吐不再增长）
    if (steps.length >= 2) {
      const prev = steps[steps.length - 2];
      const first = steps[0];
      const tpsGain = (step.throughputTps - prev.throughputTps) / Math.max(1, prev.throughputTps);
      const latBlow = step.p95LatencyMs > first.p95LatencyMs * 2;
      if (tpsGain < 0.05 && latBlow) {
        stopEarlyReason = `并发 ${concurrency} 档吞吐已饱和（增长 <5%）且 P95 延迟恶化超 2 倍，判定已达容量极限，停止后续档位`;
        break;
      }
    }
  }

  if (job.cancelled) {
    await db
      .update(benchRuns)
      .set({ status: "stopped", finishedAt: new Date() })
      .where(eq(benchRuns.id, runId));
    jobs.delete(runId);
    return;
  }

  // ---- 计算拐点与建议并发 ----
  const peak = steps.reduce((m, s) => (s.throughputTps > m.throughputTps ? s : m), steps[0]);
  // 饱和点：吞吐达到峰值 95% 的最小并发
  const satStep = steps.find((s) => s.throughputTps >= peak.throughputTps * 0.95);
  // 拐点：P95 延迟超过阈值的第一个档位
  const kneeStep = steps.find((s) => s.p95LatencyMs > config.latencyThresholdMs);
  // 建议并发：满足延迟阈值内、且错误率达标下的最大吞吐档
  const viable = steps.filter(
    (s) =>
      s.p95LatencyMs <= config.latencyThresholdMs &&
      s.avgTtftMs <= config.ttftThresholdMs &&
      (s.failed / Math.max(1, s.requests)) * 100 <= config.maxErrorRatePct,
  );
  const recommended = viable.length
    ? viable.reduce((m, s) => (s.throughputTps > m.throughputTps ? s : m), viable[0]).concurrency
    : Math.max(1, Math.floor((satStep?.concurrency ?? 1) / 2));

  const summary: CapacitySummary = {
    steps,
    peakThroughputTps: peak.throughputTps,
    peakConcurrency: peak.concurrency,
    saturationConcurrency: satStep?.concurrency ?? null,
    kneeConcurrency: kneeStep?.concurrency ?? null,
    recommendedConcurrency: recommended,
    ttftThresholdMs: config.ttftThresholdMs,
    latencyThresholdMs: config.latencyThresholdMs,
    maxErrorRatePct: config.maxErrorRatePct,
    durationMs: Date.now() - startedAt,
  };

  await db
    .update(benchRuns)
    .set({
      status: "completed",
      summary: stopEarlyReason
        ? { ...(summary as object), note: stopEarlyReason }
        : (summary as object),
      finishedAt: new Date(),
    })
    .where(eq(benchRuns.id, runId));
  jobs.delete(runId);
}
