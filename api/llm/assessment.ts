import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchRuns, reports } from "@db/schema";
import type { AssessmentConfig, EndpointConfig } from "@contracts/types";
import { buildConclusions, type Conclusion } from "../../src/lib/report";
import {
  startQualityRun,
  startCodeRun,
  startPerfRun,
  getRunWithItems,
  requestStop,
  resumeRun,
  isJobActive,
} from "./runner";
import { startCapacityRun, requestCapacityStop } from "./capacity";
import { startLongCtxRun, requestLongCtxStop } from "./longctx";
import { startToolCallRun, requestToolCallStop, resumeToolCallRun } from "./toolcall";
import { startStabilityRun, requestStabilityStop, resumeStabilityRun } from "./stability";
import { probeCapabilities } from "./probe";
import { settings } from "@db/schema";
import { DEFAULT_ENDPOINT } from "@contracts/types";

type RunType = "quality" | "code" | "perf" | "capacity" | "longctx" | "toolcall" | "stability";

interface AssessmentJob {
  cancelled: boolean;
  currentRunId?: number;
  currentRunType?: RunType;
}

const jobs = new Map<number, AssessmentJob>();

/** 按类型停止一个正在执行的子测评 run */
function stopChildRun(runType: RunType | undefined, runId: number | undefined) {
  if (!runType || !runId) return;
  switch (runType) {
    case "quality":
    case "code":
    case "perf":
      requestStop(runId);
      break;
    case "capacity":
      requestCapacityStop(runId);
      break;
    case "longctx":
      requestLongCtxStop(runId);
      break;
    case "toolcall":
      requestToolCallStop(runId);
      break;
    case "stability":
      requestStabilityStop(runId);
      break;
  }
}

/**
 * 请求停止测评任务。
 * 返回 true 表示任务在当前进程内存中（已标记取消并停止子 run）；
 * 返回 false 表示任务不在内存中（如服务重启后的僵尸任务），调用方应直接更新数据库状态。
 */
export function requestAssessmentStop(id: number): boolean {
  const j = jobs.get(id);
  if (!j) return false;
  j.cancelled = true;
  stopChildRun(j.currentRunType, j.currentRunId);
  return true;
}

// 心跳阈值：setProgress / waitForRun 轮询会频繁刷新 updated_at，
// 超过 5 分钟没有心跳的 running/pending 报告即为进程死亡遗留的僵尸任务。
const REPORT_STALE_MS = 300_000;

// 认领协调：进程冷启动（被 kimi.site 休眠唤醒）时，boot 与 list 都会先调用
// resumeStaleAssessments 把可续跑的任务装入内存 jobs，再执行 markInterruptedReports。
// markInterruptedReports 会跳过内存中的任务，因此可恢复的任务不会被误标失败，
// 只有既不在内存、心跳也超时的任务才真正标记为"服务重启，测评被中断"。

// 绝对兜底阈值：报告 24 小时无任何推进才标记失败。
// 注意：托管容器随时可能被冻结/回收，"5 分钟无心跳"不等于任务死亡——
// 恢复执行是看门狗的职责（resumeStaleAssessments 无限续跑，幂等护栏保证安全），
// failed 终态只应由 execute 的真实错误产生。这里只做最后的兜底，防止极端
// 情况下任务永远卡在 running（例如 config 损坏导致每次 resume 都在落库前崩溃）。
const REPORT_ZOMBIE_MS = 24 * 3600_000;

/**
 * 僵尸报告最终兜底（可安全重复执行）。
 * 只有 24 小时完全无推进、且不在本进程内存、子 run 也全部不活跃时才标记失败。
 */
export async function markInterruptedReports() {
  try {
    const db = getDb();
    const deadline = new Date(Date.now() - REPORT_ZOMBIE_MS);
    const stale = await db
      .select()
      .from(reports)
      .where(
        and(inArray(reports.status, ["pending", "running"]), lt(reports.updatedAt, deadline)),
      );
    for (const r of stale) {
      // 豁免：报告已被本进程看门狗认领续跑（在内存 jobs 中）→ 绝不标记失败
      if (jobs.has(r.id)) continue;
      const runIds = [
        r.qualityRunId, r.codeRunId, r.perfRunId, r.capacityRunId,
        r.longctxRunId, r.toolcallRunId, r.stabilityRunId,
      ].filter((x): x is number => x != null);
      await db
        .update(reports)
        .set({ status: "failed", error: "服务重启，测评被中断", finishedAt: new Date() })
        .where(eq(reports.id, r.id));
      // 连带清理该报告遗留的僵尸子 run
      if (runIds.length > 0) {
        await db
          .update(benchRuns)
          .set({ status: "failed", error: "服务重启，测评被中断", finishedAt: new Date() })
          .where(and(inArray(benchRuns.id, runIds), inArray(benchRuns.status, ["pending", "running"])));
      }
    }
  } catch (e) {
    console.error("markInterruptedReports failed:", e);
  }
}

async function waitForRun(
  runId: number,
  shouldStop: () => boolean,
  touch: () => Promise<void>,
): Promise<Awaited<ReturnType<typeof getRunWithItems>>> {
  for (;;) {
    if (shouldStop()) return null;
    const d = await getRunWithItems(runId);
    if (!d) return null;
    const s = d.run.status;
    if (s === "completed" || s === "failed" || s === "stopped") return d;
    await touch(); // 心跳：等待期间刷新报告 updated_at
    await new Promise((r) => setTimeout(r, 2500));
  }
}

/** 启动一次完整测评任务（生成正式报告） */
export async function startAssessment(
  config: AssessmentConfig,
  endpoint: EndpointConfig,
): Promise<number> {
  const db = getDb();
  const stageCount =
    (config.sections.quality ? config.qualityCaseIds.length : 0) +
    (config.sections.code ? config.codeProblemIds.length * config.codeSamples : 0) +
    (config.sections.perf
      ? config.perfLatencyRounds +
        (config.perfIncludePrefill ? 1 : 0) +
        config.perfStressRequests
      : 0) +
    (config.sections.capacity
      ? config.capacitySteps.length * config.capacityRequestsPerStep
      : 0) +
    (config.sections.longctx
      ? config.longctxLengths.length * config.longctxDepths.length
      : 0) +
    (config.sections.toolcall ? config.toolcallCaseIds.length : 0) +
    (config.sections.stability
      ? config.stabilityPrompts.length * config.stabilityN
      : 0);

  const [res] = await db.insert(reports).values({
    title: config.title,
    reportNo: config.reportNo,
    client: config.client,
    org: config.org,
    tester: config.tester,
    reviewer: config.reviewer,
    environment: config.environment,
    status: "running",
    progress: 0,
    total: stageCount,
    currentStage: "初始化",
    config,
  });
  const id = res.insertId;
  const job: AssessmentJob = { cancelled: false };
  jobs.set(id, job);
  void execute(id, config, endpoint, job).catch(async (e) => {
    console.error("assessment failed:", e);
    await db
      .update(reports)
      .set({ status: "failed", error: String(e), finishedAt: new Date() })
      .where(eq(reports.id, id));
    if (jobs.get(id) === job) jobs.delete(id);
  });
  return id;
}

async function setProgress(id: number, patch: Partial<typeof reports.$inferInsert>) {
  // updated_at 依赖列值变化才会自动刷新，显式写入确保心跳有效
  await getDb()
    .update(reports)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(reports.id, id));
}

async function execute(
  id: number,
  config: AssessmentConfig,
  endpoint: EndpointConfig,
  job: AssessmentJob,
) {
  const db = getDb();
  // resume 场景：从 DB 当前 progress 继续累计，避免进度回退
  const cur = (await db.select({ p: reports.progress }).from(reports).where(eq(reports.id, id)))[0];
  let completed = cur?.p ?? 0;
  const bump = async (n: number, stage: string) => {
    completed += n;
    await setProgress(id, { progress: completed, currentStage: stage });
  };
  const touch = async () => {
    await setProgress(id, {});
  };
  // 跟踪当前子 run，停止按钮可联动停止
  const trackRun = (runType: RunType, runId: number) => {
    job.currentRunType = runType;
    job.currentRunId = runId;
  };
  const untrackRun = () => {
    job.currentRunType = undefined;
    job.currentRunId = undefined;
  };

  // 读取报告当前持久化的各阶段 runId（resume 时复用，避免重复创建）
  const persisted = (await db.select().from(reports).where(eq(reports.id, id)))[0];

  // 0. 能力探测
  await setProgress(id, { currentStage: "探测模型能力画像" });
  let capabilities = persisted?.capabilities ?? null;
  if (!capabilities) {
    // 探测阶段可能发起多轮长请求（二分探测上下文长度等），期间必须持续心跳，
    // 否则容器被冻结/请求变慢超过 5 分钟就会被误判为僵尸任务
    const probeHeartbeat = setInterval(() => {
      void touch().catch(() => {});
    }, 20_000);
    try {
      capabilities = await probeCapabilities(endpoint);
    } catch (e) {
      console.error("probe failed:", e);
    } finally {
      clearInterval(probeHeartbeat);
    }
  }

  // 1. 质量
  let qualityRunId: number | null = persisted?.qualityRunId ?? null;
  if (config.sections.quality && config.qualityCaseIds.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "通用能力质量测评" });
    if (!qualityRunId) {
      qualityRunId = await startQualityRun({
        endpoint,
        maxTokens: config.qualityMaxTokens,
        temperature: config.temperature,
        caseIds: config.qualityCaseIds,
      });
      await setProgress(id, { qualityRunId });
    } else {
      await resumeRun(qualityRunId); // 复用已有 run，断点续跑
    }
    trackRun("quality", qualityRunId);
    const d = await waitForRun(qualityRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(config.qualityCaseIds.length, "通用能力质量测评 · 完成");
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "质量测评未完成");
  }

  // 2. 代码
  let codeRunId: number | null = persisted?.codeRunId ?? null;
  if (config.sections.code && config.codeProblemIds.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "代码生成能力测评（真实执行验证）" });
    if (!codeRunId) {
      codeRunId = await startCodeRun({
        endpoint,
        maxTokens: config.codeMaxTokens,
        temperature: Math.min(config.temperature, 0.4),
        samples: config.codeSamples,
        problemIds: config.codeProblemIds,
      });
      await setProgress(id, { codeRunId });
    } else {
      await resumeRun(codeRunId);
    }
    trackRun("code", codeRunId);
    const d = await waitForRun(codeRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(config.codeProblemIds.length * config.codeSamples, "代码生成能力测评 · 完成");
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "代码测评未完成");
  }

  // 3. 工具调用
  let toolcallRunId: number | null = persisted?.toolcallRunId ?? null;
  if (config.sections.toolcall && config.toolcallCaseIds.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "工具调用能力测评" });
    if (!toolcallRunId) {
      toolcallRunId = await startToolCallRun({
        endpoint,
        caseIds: config.toolcallCaseIds,
        maxTokens: 2048,
        temperature: Math.min(config.temperature, 0.2),
      });
      await setProgress(id, { toolcallRunId });
    } else {
      await resumeToolCallRun(toolcallRunId);
    }
    trackRun("toolcall", toolcallRunId);
    const d = await waitForRun(toolcallRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(config.toolcallCaseIds.length, "工具调用能力测评 · 完成");
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "工具调用测评未完成");
  }

  // 4. 稳定性
  let stabilityRunId: number | null = persisted?.stabilityRunId ?? null;
  if (config.sections.stability && config.stabilityPrompts.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "稳定性 / 一致性测评" });
    if (!stabilityRunId) {
      stabilityRunId = await startStabilityRun({
        endpoint,
        prompts: config.stabilityPrompts,
        n: config.stabilityN,
        temperature: 0,
        maxTokens: 1024,
      });
      await setProgress(id, { stabilityRunId });
    } else {
      await resumeStabilityRun(stabilityRunId);
    }
    trackRun("stability", stabilityRunId);
    const d = await waitForRun(stabilityRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(config.stabilityPrompts.length * config.stabilityN, "稳定性 / 一致性测评 · 完成");
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "稳定性测评未完成");
  }

  // 5. 长上下文
  let longctxRunId: number | null = persisted?.longctxRunId ?? null;
  if (config.sections.longctx && config.longctxLengths.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "长上下文检索测评（大海捞针）" });
    if (!longctxRunId) {
      longctxRunId = await startLongCtxRun({
        endpoint,
        lengths: config.longctxLengths,
        depths: config.longctxDepths,
        maxTokens: 4096,
        temperature: 0,
      });
      await setProgress(id, { longctxRunId });
    }
    trackRun("longctx", longctxRunId);
    const d = await waitForRun(longctxRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(
      config.longctxLengths.length * config.longctxDepths.length,
      "长上下文检索测评 · 完成",
    );
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "长上下文测评未完成");
  }

  // 6. 性能
  let perfRunId: number | null = persisted?.perfRunId ?? null;
  if (config.sections.perf && !job.cancelled) {
    await setProgress(id, { currentStage: "推理性能与效率测评" });
    if (!perfRunId) {
      perfRunId = await startPerfRun({
        endpoint,
        maxTokens: config.perfMaxTokens,
        temperature: config.temperature,
        latencyRounds: config.perfLatencyRounds,
        latencyPrompt: "",
        includePrefill: config.perfIncludePrefill,
        stressConcurrency: config.perfStressConcurrency,
        stressRequests: config.perfStressRequests,
      });
      await setProgress(id, { perfRunId });
    } else {
      await resumeRun(perfRunId);
    }
    trackRun("perf", perfRunId);
    const d = await waitForRun(perfRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(
      config.perfLatencyRounds + (config.perfIncludePrefill ? 1 : 0) + config.perfStressRequests,
      "推理性能与效率测评 · 完成",
    );
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "性能测评未完成");
  }

  // 7. 容量
  let capacityRunId: number | null = persisted?.capacityRunId ?? null;
  if (config.sections.capacity && config.capacitySteps.length > 0 && !job.cancelled) {
    await setProgress(id, { currentStage: "并发容量压测" });
    if (!capacityRunId) {
      capacityRunId = await startCapacityRun({
        endpoint,
        steps: config.capacitySteps,
        requestsPerStep: config.capacityRequestsPerStep,
        maxTokens: config.capacityMaxTokens,
        temperature: Math.min(config.temperature, 0.4),
        prompt: "请简要介绍人工智能的主要应用领域，100字以内。",
        ttftThresholdMs: 5000,
        latencyThresholdMs: 30000,
        maxErrorRatePct: 5,
      });
      await setProgress(id, { capacityRunId });
    }
    trackRun("capacity", capacityRunId);
    const d = await waitForRun(capacityRunId, () => job.cancelled, touch);
    untrackRun();
    await bump(config.capacitySteps.length * config.capacityRequestsPerStep, "并发容量压测 · 完成");
    if (!d || d.run.status !== "completed") throw new Error(d?.run.error || "容量测评未完成");
  }

  if (job.cancelled) {
    await db
      .update(reports)
      .set({
        status: "stopped",
        qualityRunId, codeRunId, perfRunId, capacityRunId,
        longctxRunId, toolcallRunId, stabilityRunId,
        capabilities: capabilities as never,
        finishedAt: new Date(),
      })
      .where(eq(reports.id, id));
    if (jobs.get(id) === job) jobs.delete(id); // 只删除自己的 job，避免误删看门狗重放的新 job
    return;
  }

  // 8. 汇总结论
  await setProgress(id, { currentStage: "汇总结论，生成报告" });
  const quality = qualityRunId ? (await getRunWithItems(qualityRunId))?.run.summary : null;
  const code = codeRunId ? (await getRunWithItems(codeRunId))?.run.summary : null;
  const perf = perfRunId ? (await getRunWithItems(perfRunId))?.run.summary : null;
  const capacity = capacityRunId ? (await getRunWithItems(capacityRunId))?.run.summary : null;
  const longctx = longctxRunId ? (await getRunWithItems(longctxRunId))?.run.summary : null;
  const toolcall = toolcallRunId ? (await getRunWithItems(toolcallRunId))?.run.summary : null;
  const stability = stabilityRunId ? (await getRunWithItems(stabilityRunId))?.run.summary : null;

  const conclusion: Conclusion = buildConclusions({
    quality: quality as never,
    code: code as never,
    perf: perf as never,
  });

  // 将容量结论并入发现与建议
  if (capacity && typeof capacity === "object" && "recommendedConcurrency" in capacity) {
    const cap = capacity as { recommendedConcurrency: number; peakThroughputTps: number; peakConcurrency: number; saturationConcurrency: number | null };
    conclusion.findings.push(
      `并发容量测评：建议最大并发 ${cap.recommendedConcurrency} 人同时使用；峰值总吞吐 ${cap.peakThroughputTps} tok/s（并发 ${cap.peakConcurrency} 档）` +
        (cap.saturationConcurrency ? `，吞吐饱和拐点在并发 ${cap.saturationConcurrency}` : "") + "。",
    );
  }

  // 长上下文结论
  if (longctx && typeof longctx === "object" && "accuracy" in longctx) {
    const lc = longctx as { accuracy: number; passed: number; total: number; maxLenFullyPassed: number };
    conclusion.findings.push(
      `长上下文检索测评：大海捞针准确率 ${lc.accuracy}%（${lc.passed}/${lc.total} 组合命中）` +
        (lc.maxLenFullyPassed > 0 ? `，全通过最大长度 ${(lc.maxLenFullyPassed / 1000).toFixed(0)}K tokens` : "") + "。",
    );
  }

  // 工具调用结论
  if (toolcall && typeof toolcall === "object" && "accuracy" in toolcall) {
    const tc = toolcall as { accuracy: number; passed: number; total: number };
    conclusion.findings.push(
      `工具调用测评：结构化调用准确率 ${tc.accuracy}%（${tc.passed}/${tc.total} 题通过，覆盖单工具、多工具选择、嵌套参数场景）。`,
    );
  }

  // 稳定性结论
  if (stability && typeof stability === "object" && "overallConsistency" in stability) {
    const st = stability as { overallConsistency: number; exactMatchRate: number; n: number };
    conclusion.findings.push(
      `稳定性测评：同一 Prompt 重复 ${st.n} 次，整体一致性 ${st.overallConsistency}%、完全一致率 ${st.exactMatchRate}%（temperature=0）。`,
    );
  }

  await db
    .update(reports)
    .set({
      status: "completed",
      progress: completed,
      currentStage: "已完成",
      qualityRunId, codeRunId, perfRunId, capacityRunId,
      longctxRunId, toolcallRunId, stabilityRunId,
      conclusion: conclusion as never,
      capabilities: capabilities as never,
      finishedAt: new Date(),
    })
    .where(eq(reports.id, id));
  if (jobs.get(id) === job) jobs.delete(id); // 只删除自己的 job
}

// ---------- 看门狗：进程存活期间自动续跑中断的报告 ----------

async function readEndpointConfig(): Promise<EndpointConfig> {
  // 优先级：数据库 settings > 环境变量 > 内置占位默认值
  const envBase = process.env.LLM_BASE_URL;
  const envKey = process.env.LLM_API_KEY;
  const envModel = process.env.LLM_MODEL;
  try {
    const rows = await getDb().select().from(settings).where(eq(settings.key, "endpoint"));
    const saved = rows[0]?.value as Partial<EndpointConfig> | undefined;
    return {
      baseUrl: saved?.baseUrl || envBase || DEFAULT_ENDPOINT.baseUrl,
      apiKey: saved?.apiKey || envKey || DEFAULT_ENDPOINT.apiKey,
      model: saved?.model || envModel || DEFAULT_ENDPOINT.model,
    };
  } catch {
    return {
      baseUrl: envBase || DEFAULT_ENDPOINT.baseUrl,
      apiKey: envKey || DEFAULT_ENDPOINT.apiKey,
      model: envModel || DEFAULT_ENDPOINT.model,
    };
  }
}

/** 按 run 类型续跑子任务 */
async function resumeChildRun(runType: string, runId: number) {
  if (runType === "toolcall") await resumeToolCallRun(runId);
  else if (runType === "stability") await resumeStabilityRun(runId);
  else await resumeRun(runId); // quality/code/perf
}

/**
 * 扫描并续跑处于 running/pending 状态、但执行器不在本进程内存的报告。
 * 这是进程被重启/分片后的自愈机制：报告数据已落库，从最近的断点继续执行，
 * 各子执行器内部的幂等护栏保证已完成的题目不会重复请求。
 * 可安全重复调用（已在内存执行中的报告直接跳过）。
 */
let resumeMutex = false;
export async function resumeStaleAssessments() {
  // 互斥：防止 boot 的同步认领与看门狗首次 tick 并发导致同一报告被 resume 两次
  if (resumeMutex) return;
  resumeMutex = true;
  try {
    await doResumeStaleAssessments();
  } finally {
    resumeMutex = false;
  }
}

async function doResumeStaleAssessments() {
  const db = getDb();
  const stale = await db
    .select()
    .from(reports)
    .where(inArray(reports.status, ["running", "pending"]));
  const now = Date.now();
  for (const r of stale) {
    // 在本进程内存中：若 execute 仍活跃会刷新心跳，直接跳过；
    // 但若心跳超时（execute 因进程休眠/异常中断而泄漏，jobs 残留），强制重放。
    if (jobs.has(r.id)) {
      const staleMs = now - new Date(r.updatedAt as unknown as Date).getTime();
      if (staleMs < REPORT_STALE_MS) continue; // 活跃，跳过
      console.warn(`[watchdog] assessment ${r.id} in-memory job leaked (stale ${Math.round(staleMs / 1000)}s), force replay`);
      // 容器冻结-恢复场景：老 execute 可能还活着。先给它发取消信号让它在下一个
      // 检查点自行退出（退出时只删自己的 job，不会误删下面新建的 job）
      const old = jobs.get(r.id);
      if (old) old.cancelled = true;
      jobs.delete(r.id);
    }
    const config = r.config as AssessmentConfig;
    const endpoint = await readEndpointConfig();
    const job: AssessmentJob = { cancelled: false };
    jobs.set(r.id, job);
    console.log(`[watchdog] resuming assessment ${r.id} (stage: ${r.currentStage})`);
    void execute(r.id, config, endpoint, job).catch(async (e) => {
      console.error("assessment resume failed:", e);
      await db
        .update(reports)
        .set({ status: "failed", error: String(e), finishedAt: new Date() })
        .where(eq(reports.id, r.id));
      if (jobs.get(r.id) === job) jobs.delete(r.id);
    });
  }

  // 同时续跑独立的（非报告编排）悬空 run——用户在单测页面发起的测评
  const orphanRuns = await db
    .select()
    .from(benchRuns)
    .where(
      and(
        inArray(benchRuns.status, ["running", "pending"]),
        inArray(benchRuns.type, ["quality", "code", "perf", "toolcall", "stability"]),
      ),
    );
  for (const run of orphanRuns) {
    if (isJobActive(run.id)) continue;
    // 属于某个报告编排的子 run 由上面的报告 resume 负责，这里只处理独立发起的
    const belongsToReport = stale.some((r) =>
      [r.qualityRunId, r.codeRunId, r.perfRunId, r.toolcallRunId, r.stabilityRunId].includes(run.id),
    );
    if (belongsToReport) continue;
    console.log(`[watchdog] resuming orphan run ${run.id} (${run.type})`);
    await resumeChildRun(run.type, run.id);
  }
}

let watchdogStarted = false;
/** 启动看门狗：每 30 秒扫描一次，进程存活期间持续自愈 */
export function startWatchdog() {
  if (watchdogStarted) return;
  watchdogStarted = true;
  const tick = async () => {
    try {
      await resumeStaleAssessments();
    } catch (e) {
      console.error("[watchdog] tick failed:", e);
    }
  };
  void tick(); // 启动即执行一次
  setInterval(tick, 30_000);
}
