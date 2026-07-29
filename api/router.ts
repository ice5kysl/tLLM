import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { createRouter, publicQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { settings } from "@db/schema";
import { DEFAULT_ENDPOINT, type EndpointConfig, type EndpointProfile } from "@contracts/types";
import { chatStream, testConnection } from "./llm/client";
import { probeCapabilities } from "./llm/probe";
import { startCapacityRun } from "./llm/capacity";
import {
  deleteRun,
  getRunWithItems,
  listRuns,
  startCodeRun,
  startPerfRun,
  startQualityRun,
  stopRun,
} from "./llm/runner";
import { machineMetrics, reports } from "@db/schema";
import { desc } from "drizzle-orm";
import type {
  AssessmentConfig,
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCapabilities,
  PerfSummary,
  QualitySummary,
  StabilitySummary,
  ToolCallSummary,
} from "@contracts/types";
import { startAssessment, requestAssessmentStop, markInterruptedReports, resumeStaleAssessments } from "./llm/assessment";
import { buildReportDocx } from "./llm/reportDocx";
import { buildReportMarkdown, codeProblemStats } from "@contracts/reportMd";
import { startLongCtxRun, requestLongCtxStop } from "./llm/longctx";
import { startStabilityRun, requestStabilityStop } from "./llm/stability";
import { startToolCallRun, requestToolCallStop } from "./llm/toolcall";
import { startModelCompareRun, requestModelCompareStop } from "./llm/modelcompare";
import { requestCapacityStop } from "./llm/capacity";
import { benchRuns } from "@db/schema";
import type { CompareMetric } from "@contracts/types";

const endpointSchema = z.object({
  baseUrl: z.string().min(1),
  apiKey: z.string().min(1),
  model: z.string().min(1),
});

/** 组装报告导出数据（markdown/docx 共用） */
async function assembleExport(id: number) {
  const rows = await getDb().select().from(reports).where(eq(reports.id, id));
  const r = rows[0];
  if (!r) return null;
  const q = r.qualityRunId ? await getRunWithItems(r.qualityRunId) : null;
  const c = r.codeRunId ? await getRunWithItems(r.codeRunId) : null;
  const p = r.perfRunId ? await getRunWithItems(r.perfRunId) : null;
  const cap = r.capacityRunId ? await getRunWithItems(r.capacityRunId) : null;
  const endpoint = await getEndpointConfig();
  const cfg = (r.config ?? {}) as { environment?: string };
  const conclusion = (r.conclusion ?? {
    overallScore: 0,
    overallGrade: "—",
    perfScore: null,
    findings: [],
    suggestions: [],
    overview: "测评未完成或未生成结论。",
  }) as never;
  const meta = {
    title: r.title,
    client: r.client ?? "",
    org: r.org ?? "",
    tester: r.tester ?? "",
    reviewer: r.reviewer ?? "",
    environment: r.environment ?? cfg.environment ?? "",
    date: new Date(r.createdAt).toLocaleDateString("zh-CN"),
    reportNo: r.reportNo,
    model: endpoint.model,
  };
  const quality = (q?.run.summary as QualitySummary) ?? null;
  const code = (c?.run.summary as CodeSummary) ?? null;
  const perf = (p?.run.summary as PerfSummary) ?? null;
  const capacity = (cap?.run.summary as CapacitySummary) ?? null;
  const lc = r.longctxRunId ? await getRunWithItems(r.longctxRunId) : null;
  const tc = r.toolcallRunId ? await getRunWithItems(r.toolcallRunId) : null;
  const st = r.stabilityRunId ? await getRunWithItems(r.stabilityRunId) : null;
  const longctx = (lc?.run.summary as LongCtxSummary) ?? null;
  const toolcall = (tc?.run.summary as ToolCallSummary) ?? null;
  const stability = (st?.run.summary as StabilitySummary) ?? null;
  const stats = c ? codeProblemStats(c.items) : [];
  const capabilities = (r.capabilities as ModelCapabilities) ?? null;
  const markdown = buildReportMarkdown({
    meta,
    conclusion: conclusion as never,
    capabilities,
    quality,
    code,
    codeProblemStats: stats,
    perf,
    capacity,
    longctx,
    toolcall,
    stability,
  });
  return {
    meta,
    conclusion: conclusion as never,
    capabilities,
    quality,
    code,
    codeProblemStats: stats,
    perf,
    capacity,
    longctx,
    toolcall,
    stability,
    markdown,
  };
}

/** 环境变量兜底端点（不入库、不进代码仓库） */
function envEndpoint(): Partial<EndpointConfig> {
  return {
    baseUrl: process.env.LLM_BASE_URL,
    apiKey: process.env.LLM_API_KEY,
    model: process.env.LLM_MODEL,
  };
}

/** 读取生效的端点配置：数据库 settings > 环境变量 > 内置占位默认值 */
async function getEndpointConfig(): Promise<EndpointConfig> {
  const env = envEndpoint();
  try {
    const rows = await getDb()
      .select()
      .from(settings)
      .where(eq(settings.key, "endpoint"));
    const saved = rows[0]?.value as Partial<EndpointConfig> | undefined;
    return {
      baseUrl: saved?.baseUrl || env.baseUrl || DEFAULT_ENDPOINT.baseUrl,
      apiKey: saved?.apiKey || env.apiKey || DEFAULT_ENDPOINT.apiKey,
      model: saved?.model || env.model || DEFAULT_ENDPOINT.model,
    };
  } catch {
    return {
      baseUrl: env.baseUrl || DEFAULT_ENDPOINT.baseUrl,
      apiKey: env.apiKey || DEFAULT_ENDPOINT.apiKey,
      model: env.model || DEFAULT_ENDPOINT.model,
    };
  }
}

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),

  settings: createRouter({
    getEndpoint: publicQuery.query(async () => getEndpointConfig()),
    setEndpoint: publicQuery
      .input(endpointSchema)
      .mutation(async ({ input }) => {
        const db = getDb();
        await db
          .insert(settings)
          .values({ key: "endpoint", value: input })
          .onDuplicateKeyUpdate({ set: { value: input } });
        return { ok: true };
      }),

    /** 多端点配置列表（用于多模型对比） */
    listEndpoints: publicQuery.query(async () => {
      const rows = await getDb().select().from(settings).where(eq(settings.key, "endpoints"));
      const saved = rows[0]?.value as EndpointProfile[] | undefined;
      if (saved && saved.length > 0) return saved;
      // 默认把当前端点作为唯一一个
      const cur = await getEndpointConfig();
      return [{ id: "default", name: cur.model, ...cur }] as EndpointProfile[];
    }),
    saveEndpoints: publicQuery
      .input(z.array(z.object({
        id: z.string(), name: z.string(),
        baseUrl: z.string().min(1), apiKey: z.string().min(1), model: z.string().min(1),
      })))
      .mutation(async ({ input }) => {
        await getDb()
          .insert(settings)
          .values({ key: "endpoints", value: input as never })
          .onDuplicateKeyUpdate({ set: { value: input as never } });
        return { ok: true };
      }),
  }),

  connection: createRouter({
    test: publicQuery
      .input(z.object({ endpoint: endpointSchema.optional() }).optional())
      .mutation(async ({ input }) => {
        const endpoint = input?.endpoint ?? (await getEndpointConfig());
        return testConnection(endpoint);
      }),

    /** 深度探测模型能力画像（thinking/tool/上下文/缓存配置），结果缓存到 settings */
    probe: publicQuery
      .input(z.object({ endpoint: endpointSchema.optional() }).optional())
      .mutation(async ({ input }) => {
        const endpoint = input?.endpoint ?? (await getEndpointConfig());
        const caps = await probeCapabilities(endpoint);
        await getDb()
          .insert(settings)
          .values({ key: "capabilities", value: caps as unknown as Record<string, unknown> })
          .onDuplicateKeyUpdate({ set: { value: caps as unknown as Record<string, unknown> } });
        return caps;
      }),

    capabilities: publicQuery.query(async () => {
      const rows = await getDb()
        .select()
        .from(settings)
        .where(eq(settings.key, "capabilities"));
      return (rows[0]?.value as ModelCapabilities | undefined) ?? null;
    }),
  }),

  /** 机器资源指标接收（由部署机上的采集脚本上报） */
  machine: createRouter({
    ingest: publicQuery
      .input(
        z.object({
          hostname: z.string().optional(),
          cpuPercent: z.number().nullish(),
          memUsedMb: z.number().int().nullish(),
          memTotalMb: z.number().int().nullish(),
          memPercent: z.number().nullish(),
          gpuName: z.string().nullish(),
          gpuUtilPercent: z.number().nullish(),
          gpuMemUsedMb: z.number().int().nullish(),
          gpuMemTotalMb: z.number().int().nullish(),
          gpuTempC: z.number().nullish(),
          gpuPowerW: z.number().nullish(),
          sampledAt: z.string().optional(),
        }),
      )
      .mutation(async ({ input }) => {
        await getDb().insert(machineMetrics).values({
          hostname: input.hostname ?? null,
          cpuPercent: input.cpuPercent ?? null,
          memUsedMb: input.memUsedMb ?? null,
          memTotalMb: input.memTotalMb ?? null,
          memPercent: input.memPercent ?? null,
          gpuName: input.gpuName ?? null,
          gpuUtilPercent: input.gpuUtilPercent ?? null,
          gpuMemUsedMb: input.gpuMemUsedMb ?? null,
          gpuMemTotalMb: input.gpuMemTotalMb ?? null,
          gpuTempC: input.gpuTempC ?? null,
          gpuPowerW: input.gpuPowerW ?? null,
          sampledAt: input.sampledAt ? new Date(input.sampledAt) : null,
        });
        return { ok: true };
      }),

    latest: publicQuery.query(async () => {
      const rows = await getDb()
        .select()
        .from(machineMetrics)
        .orderBy(desc(machineMetrics.id))
        .limit(120);
      return rows.reverse(); // 时间升序
    }),

    clear: publicQuery.mutation(async () => {
      await getDb().delete(machineMetrics);
      return { ok: true };
    }),

    /** 推理服务 /metrics（Prometheus）指标——采集器不可用时的回退数据源 */
    vllmMetrics: publicQuery.query(async () => {
      const endpoint = await getEndpointConfig();
      const metricsUrl = endpoint.baseUrl.replace(/\/v1\/?$/, "") + "/metrics";
      try {
        const res = await fetch(metricsUrl, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          return { available: false as const, url: metricsUrl, error: `HTTP ${res.status}`, metrics: [] as { name: string; value: number }[] };
        }
        const text = await res.text();
        const wanted = new Set([
          "vllm:num_requests_running",
          "vllm:num_requests_waiting",
          "vllm:kv_cache_usage_perc", // vLLM ≥ 0.9 新名
          "vllm:gpu_cache_usage_perc", // 旧版名称
          "vllm:cpu_cache_usage_perc",
          "vllm:prompt_tokens_total",
          "vllm:generation_tokens_total",
          "vllm:request_success_total",
          "vllm:num_preemptions_total",
          "vllm:avg_prompt_throughput_toks_per_s",
          "vllm:avg_generation_throughput_toks_per_s",
        ]);
        // 同名指标按 label 分多行（如 request_success_total 按完成原因分行），聚合成单值
        const agg = new Map<string, number>();
        for (const line of text.split("\n")) {
          if (!line || line.startsWith("#")) continue;
          const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+([0-9.eE+-]+)$/);
          if (m && wanted.has(m[1])) {
            agg.set(m[1], (agg.get(m[1]) ?? 0) + parseFloat(m[3]));
          }
        }
        const metrics = Array.from(agg.entries()).map(([name, value]) => ({ name, value }));
        return { available: true as const, url: metricsUrl, error: null, metrics };
      } catch (e) {
        return {
          available: false as const,
          url: metricsUrl,
          error: e instanceof Error ? e.message : String(e),
          metrics: [] as { name: string; value: number }[],
        };
      }
    }),
  }),

  chat: createRouter({
    send: publicQuery
      .input(
        z.object({
          message: z.string().min(1),
          system: z.string().optional(),
          maxTokens: z.number().int().min(16).max(32768).default(4096),
          temperature: z.number().min(0).max(2).default(0.6),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const messages = [
          ...(input.system
            ? [{ role: "system" as const, content: input.system }]
            : []),
          { role: "user" as const, content: input.message },
        ];
        return chatStream(endpoint, messages, {
          maxTokens: input.maxTokens,
          temperature: input.temperature,
        });
      }),
  }),

  /** 测评任务（生成正式报告的一次完整测评） */
  assessments: createRouter({
    start: publicQuery
      .input(
        z.object({
          title: z.string().min(1),
          reportNo: z.string().min(1),
          client: z.string().default(""),
          org: z.string().default(""),
          tester: z.string().default(""),
          reviewer: z.string().default(""),
          environment: z.string().default(""),
          sections: z.object({
            quality: z.boolean(),
            code: z.boolean(),
            perf: z.boolean(),
            capacity: z.boolean(),
            longctx: z.boolean().default(false),
            toolcall: z.boolean().default(false),
            stability: z.boolean().default(false),
          }),
          qualityCaseIds: z.array(z.string()).default([]),
          qualityMaxTokens: z.number().int().default(4096),
          codeProblemIds: z.array(z.string()).default([]),
          codeSamples: z.number().int().min(1).max(5).default(1),
          codeMaxTokens: z.number().int().default(4096),
          perfLatencyRounds: z.number().int().default(5),
          perfMaxTokens: z.number().int().default(1024),
          perfIncludePrefill: z.boolean().default(true),
          perfStressConcurrency: z.number().int().default(4),
          perfStressRequests: z.number().int().default(16),
          capacitySteps: z.array(z.number().int()).default([1, 2, 4, 8]),
          capacityRequestsPerStep: z.number().int().default(8),
          capacityMaxTokens: z.number().int().default(256),
          longctxLengths: z.array(z.number().int()).default([4000, 16000, 32000]),
          longctxDepths: z.array(z.number().int()).default([10, 50, 90]),
          toolcallCaseIds: z.array(z.string()).default([]),
          stabilityPrompts: z.array(z.string()).default([]),
          stabilityN: z.number().int().min(2).max(10).default(5),
          temperature: z.number().default(0.6),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const id = await startAssessment(input as AssessmentConfig, endpoint);
        return { id };
      }),

    list: publicQuery.query(async () => {
      // 冷启动场景：list 往往是进程被唤醒后的首个请求。必须先让看门狗认领
      // 可续跑的任务（装入内存），再做僵尸清理，否则仍在跑/可恢复的任务会被误标失败。
      await resumeStaleAssessments().catch(() => {});
      await markInterruptedReports();
      return getDb().select().from(reports).orderBy(desc(reports.createdAt));
    }),

    get: publicQuery
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const rows = await getDb().select().from(reports).where(eq(reports.id, input.id));
        return rows[0] ?? null;
      }),

    stop: publicQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const stopped = requestAssessmentStop(input.id);
        if (!stopped) {
          // 任务不在当前进程内存（如服务重启后的僵尸任务）——直接更新数据库状态
          await getDb()
            .update(reports)
            .set({ status: "stopped", finishedAt: new Date() })
            .where(and(eq(reports.id, input.id), inArray(reports.status, ["pending", "running"])));
        }
        return { ok: true };
      }),

    remove: publicQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await getDb().delete(reports).where(eq(reports.id, input.id));
        return { ok: true };
      }),

    /** 保存编辑后的结论/发现/建议/概述（覆盖自动生成的） */
    updateConclusion: publicQuery
      .input(
        z.object({
          id: z.number(),
          conclusion: z.object({
            overallScore: z.number(),
            overallGrade: z.string(),
            perfScore: z.number().nullable(),
            findings: z.array(z.string()),
            suggestions: z.array(z.string()),
            overview: z.string(),
          }),
          meta: z
            .object({
              title: z.string().optional(),
              client: z.string().optional(),
              org: z.string().optional(),
              tester: z.string().optional(),
              reviewer: z.string().optional(),
              environment: z.string().optional(),
            })
            .optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const patch: Record<string, unknown> = { conclusion: input.conclusion };
        if (input.meta) {
          if (input.meta.title !== undefined) patch.title = input.meta.title;
          if (input.meta.client !== undefined) patch.client = input.meta.client;
          if (input.meta.org !== undefined) patch.org = input.meta.org;
          if (input.meta.tester !== undefined) patch.tester = input.meta.tester;
          if (input.meta.reviewer !== undefined) patch.reviewer = input.meta.reviewer;
          if (input.meta.environment !== undefined) patch.environment = input.meta.environment;
        }
        await getDb().update(reports).set(patch).where(eq(reports.id, input.id));
        return { ok: true };
      }),

    /** 组装导出所需的完整数据 */
    exportData: publicQuery
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const rows = await getDb().select().from(reports).where(eq(reports.id, input.id));
        const r = rows[0];
        if (!r) return null;
        const q = r.qualityRunId ? await getRunWithItems(r.qualityRunId) : null;
        const c = r.codeRunId ? await getRunWithItems(r.codeRunId) : null;
        const p = r.perfRunId ? await getRunWithItems(r.perfRunId) : null;
        const cap = r.capacityRunId ? await getRunWithItems(r.capacityRunId) : null;
        const lc = r.longctxRunId ? await getRunWithItems(r.longctxRunId) : null;
        const tc = r.toolcallRunId ? await getRunWithItems(r.toolcallRunId) : null;
        const st = r.stabilityRunId ? await getRunWithItems(r.stabilityRunId) : null;
        const endpoint = await getEndpointConfig();
        return {
          report: r,
          quality: q ? { summary: q.run.summary as QualitySummary, items: q.items } : null,
          code: c ? { summary: c.run.summary as CodeSummary, items: c.items } : null,
          perf: p ? { summary: p.run.summary as PerfSummary, items: p.items } : null,
          capacity: cap ? { summary: cap.run.summary as CapacitySummary, items: cap.items } : null,
          longctx: lc ? { summary: lc.run.summary as LongCtxSummary, items: lc.items } : null,
          toolcall: tc ? { summary: tc.run.summary as ToolCallSummary, items: tc.items } : null,
          stability: st ? { summary: st.run.summary as StabilitySummary, items: st.items } : null,
          model: endpoint.model,
        };
      }),

    exportMarkdown: publicQuery
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const data = await assembleExport(input.id);
        if (!data) throw new Error("报告不存在");
        return { filename: `${data.meta.reportNo}.md`, markdown: data.markdown };
      }),

    exportDocx: publicQuery
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        const data = await assembleExport(input.id);
        if (!data) throw new Error("报告不存在");
        const buf = await buildReportDocx({
          meta: data.meta,
          conclusion: data.conclusion,
          capabilities: data.capabilities,
          quality: data.quality,
          code: data.code,
          codeProblemStats: data.codeProblemStats,
          perf: data.perf,
          capacity: data.capacity,
          longctx: data.longctx,
          toolcall: data.toolcall,
          stability: data.stability,
        });
        return {
          filename: `${data.meta.reportNo}.docx`,
          base64: buf.toString("base64"),
        };
      }),
  }),

  runs: createRouter({
    startQuality: publicQuery
      .input(
        z.object({
          maxTokens: z.number().int().min(256).max(32768).default(4096),
          temperature: z.number().min(0).max(2).default(0.6),
          caseIds: z.array(z.string()).min(1),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startQualityRun({
          endpoint,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          caseIds: input.caseIds,
        });
        return { runId };
      }),

    startPerf: publicQuery
      .input(
        z.object({
          maxTokens: z.number().int().min(128).max(32768).default(1024),
          temperature: z.number().min(0).max(2).default(0.6),
          latencyRounds: z.number().int().min(0).max(50).default(5),
          latencyPrompt: z.string().default(""),
          includePrefill: z.boolean().default(true),
          stressConcurrency: z.number().int().min(0).max(64).default(4),
          stressRequests: z.number().int().min(0).max(500).default(16),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startPerfRun({
          endpoint,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          latencyRounds: input.latencyRounds,
          latencyPrompt: input.latencyPrompt,
          includePrefill: input.includePrefill,
          stressConcurrency: input.stressConcurrency,
          stressRequests: input.stressRequests,
        });
        return { runId };
      }),

    startCode: publicQuery
      .input(
        z.object({
          maxTokens: z.number().int().min(512).max(32768).default(4096),
          temperature: z.number().min(0).max(2).default(0.2),
          samples: z.number().int().min(1).max(5).default(1),
          problemIds: z.array(z.string()).min(1),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startCodeRun({
          endpoint,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          samples: input.samples,
          problemIds: input.problemIds,
        });
        return { runId };
      }),

    startLongCtx: publicQuery
      .input(
        z.object({
          lengths: z.array(z.number().int()).min(1).default([4000, 16000]),
          depths: z.array(z.number().int()).min(1).default([10, 50, 90]),
          maxTokens: z.number().int().default(2048),
          temperature: z.number().default(0.2),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startLongCtxRun({
          endpoint,
          lengths: input.lengths,
          depths: input.depths,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
        });
        return { runId };
      }),

    startStability: publicQuery
      .input(z.object({
        prompts: z.array(z.string().min(1)).min(1),
        n: z.number().int().min(2).max(10).default(5),
        temperature: z.number().min(0).max(2).default(0),
        maxTokens: z.number().int().default(1024),
      }))
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startStabilityRun({
          endpoint, prompts: input.prompts, n: input.n,
          temperature: input.temperature, maxTokens: input.maxTokens,
        });
        return { runId };
      }),

    startToolCall: publicQuery
      .input(z.object({
        caseIds: z.array(z.string()).min(1),
        maxTokens: z.number().int().default(2048),
        temperature: z.number().min(0).max(2).default(0.2),
      }))
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startToolCallRun({
          endpoint, caseIds: input.caseIds,
          maxTokens: input.maxTokens, temperature: input.temperature,
        });
        return { runId };
      }),

    startModelCompare: publicQuery
      .input(z.object({
        endpoints: z.array(endpointSchema).min(2).max(4),
        caseIds: z.array(z.string()).min(1),
        maxTokens: z.number().int().default(4096),
        temperature: z.number().min(0).max(2).default(0.6),
      }))
      .mutation(async ({ input }) => {
        const runId = await startModelCompareRun({
          endpoints: input.endpoints, caseIds: input.caseIds,
          maxTokens: input.maxTokens, temperature: input.temperature,
        });
        return { runId };
      }),

    /** 历史对比：两次同类型测评并排对比 */
    compare: publicQuery
      .input(z.object({ runA: z.number(), runB: z.number() }))
      .query(async ({ input }) => {
        const a = await getRunWithItems(input.runA);
        const b = await getRunWithItems(input.runB);
        if (!a || !b) return null;
        const metrics: CompareMetric[] = [];
        const sa = a.run.summary as never;
        const sb = b.run.summary as never;

        if (a.run.type === "quality") {
          const qa = sa as QualitySummary, qb = sb as QualitySummary;
          metrics.push(
            { label: "综合得分", a: qa.score, b: qb.score, unit: "分", higherIsBetter: true },
            { label: "通过率", a: Math.round((qa.passed / Math.max(1, qa.total)) * 100), b: Math.round((qb.passed / Math.max(1, qb.total)) * 100), unit: "%", higherIsBetter: true },
            { label: "平均 TTFT", a: qa.avgTtftMs, b: qb.avgTtftMs, unit: "ms", higherIsBetter: false },
            { label: "平均响应时间", a: qa.avgTotalMs, b: qb.avgTotalMs, unit: "ms", higherIsBetter: false },
            { label: "平均解码速度", a: qa.avgTps, b: qb.avgTps, unit: "tok/s", higherIsBetter: true },
          );
          const cats = [...new Set([...qa.categories.map((c) => c.label), ...qb.categories.map((c) => c.label)])];
          const qualityDetail = cats.map((label) => ({
            category: label,
            a: qa.categories.find((c) => c.label === label)?.score ?? 0,
            b: qb.categories.find((c) => c.label === label)?.score ?? 0,
          }));
          return { runA: a.run, runB: b.run, metrics, qualityDetail };
        }
        if (a.run.type === "code") {
          const ca = sa as CodeSummary, cb = sb as CodeSummary;
          metrics.push(
            { label: "pass@1", a: ca.pass1, b: cb.pass1, unit: "%", higherIsBetter: true },
            { label: "pass@k", a: ca.passk, b: cb.passk, unit: "%", higherIsBetter: true },
            { label: "样本通过率", a: Math.round((ca.passedSamples / Math.max(1, ca.totalSamples)) * 100), b: Math.round((cb.passedSamples / Math.max(1, cb.totalSamples)) * 100), unit: "%", higherIsBetter: true },
            { label: "平均 TTFT", a: ca.avgTtftMs, b: cb.avgTtftMs, unit: "ms", higherIsBetter: false },
            { label: "平均解码速度", a: ca.avgTps, b: cb.avgTps, unit: "tok/s", higherIsBetter: true },
          );
        }
        if (a.run.type === "perf") {
          const pa = sa as PerfSummary, pb = sb as PerfSummary;
          if (pa.latency && pb.latency) {
            metrics.push(
              { label: "平均 TTFT", a: pa.latency.avgTtftMs, b: pb.latency.avgTtftMs, unit: "ms", higherIsBetter: false },
              { label: "P95 TTFT", a: pa.latency.p95TtftMs, b: pb.latency.p95TtftMs, unit: "ms", higherIsBetter: false },
              { label: "平均响应时间", a: pa.latency.avgTotalMs, b: pb.latency.avgTotalMs, unit: "ms", higherIsBetter: false },
              { label: "平均解码速度", a: pa.latency.avgTps, b: pb.latency.avgTps, unit: "tok/s", higherIsBetter: true },
            );
          }
          if (pa.prefill && pb.prefill)
            metrics.push({ label: "预填充速度", a: pa.prefill.prefillTps, b: pb.prefill.prefillTps, unit: "tok/s", higherIsBetter: true });
          if (pa.stress && pb.stress)
            metrics.push(
              { label: "并发总吞吐", a: pa.stress.throughputTps, b: pb.stress.throughputTps, unit: "tok/s", higherIsBetter: true },
              { label: "请求成功率", a: Math.round((pa.stress.succeeded / Math.max(1, pa.stress.requests)) * 100), b: Math.round((pb.stress.succeeded / Math.max(1, pb.stress.requests)) * 100), unit: "%", higherIsBetter: true },
            );
        }
        if (a.run.type === "capacity") {
          const ca = sa as CapacitySummary, cb = sb as CapacitySummary;
          metrics.push(
            { label: "建议最大并发", a: ca.recommendedConcurrency, b: cb.recommendedConcurrency, unit: "人", higherIsBetter: true },
            { label: "峰值总吞吐", a: ca.peakThroughputTps, b: cb.peakThroughputTps, unit: "tok/s", higherIsBetter: true },
          );
        }
        if (a.run.type === "longctx") {
          const la = sa as LongCtxSummary, lb = sb as LongCtxSummary;
          metrics.push(
            { label: "检索准确率", a: la.accuracy, b: lb.accuracy, unit: "%", higherIsBetter: true },
            { label: "全通过最大长度", a: la.maxLenFullyPassed, b: lb.maxLenFullyPassed, unit: "字符", higherIsBetter: true },
            { label: "平均 TTFT", a: la.avgTtftMs, b: lb.avgTtftMs, unit: "ms", higherIsBetter: false },
          );
        }
        return { runA: a.run, runB: b.run, metrics };
      }),

    startCapacity: publicQuery
      .input(
        z.object({
          steps: z.array(z.number().int().min(1).max(256)).min(1).default([1, 2, 4, 8, 16, 32]),
          requestsPerStep: z.number().int().min(1).max(100).default(8),
          maxTokens: z.number().int().min(64).max(4096).default(256),
          temperature: z.number().min(0).max(2).default(0.2),
          prompt: z.string().default(""),
          ttftThresholdMs: z.number().int().default(5000),
          latencyThresholdMs: z.number().int().default(30000),
          maxErrorRatePct: z.number().default(5),
        }),
      )
      .mutation(async ({ input }) => {
        const endpoint = await getEndpointConfig();
        const runId = await startCapacityRun({
          endpoint,
          steps: input.steps,
          requestsPerStep: input.requestsPerStep,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          prompt: input.prompt || "请简要介绍人工智能的主要应用领域，100字以内。",
          ttftThresholdMs: input.ttftThresholdMs,
          latencyThresholdMs: input.latencyThresholdMs,
          maxErrorRatePct: input.maxErrorRatePct,
        });
        return { runId };
      }),

    stop: publicQuery
      .input(z.object({ runId: z.number() }))
      .mutation(async ({ input }) => {
        // 按 run 类型分发到对应模块的取消标志，再兜底更新 DB（任务不在内存时）
        const rows = await getDb().select().from(benchRuns).where(eq(benchRuns.id, input.runId));
        const runType = rows[0]?.type;
        switch (runType) {
          case "capacity":
            requestCapacityStop(input.runId);
            break;
          case "longctx":
            requestLongCtxStop(input.runId);
            break;
          case "stability":
            requestStabilityStop(input.runId);
            break;
          case "toolcall":
            requestToolCallStop(input.runId);
            break;
          case "modelcompare":
            requestModelCompareStop(input.runId);
            break;
          default:
            break; // quality/perf/code 由 stopRun 内部 requestStop 处理
        }
        await stopRun(input.runId);
        return { ok: true };
      }),

    list: publicQuery.query(async () => listRuns()),

    get: publicQuery
      .input(z.object({ runId: z.number() }))
      .query(async ({ input }) => getRunWithItems(input.runId)),

    remove: publicQuery
      .input(z.object({ runId: z.number() }))
      .mutation(async ({ input }) => {
        await deleteRun(input.runId);
        return { ok: true };
      }),
  }),
});

export type AppRouter = typeof appRouter;
