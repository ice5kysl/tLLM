import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import type { EndpointConfig, ToolCallSummary } from "@contracts/types";
import { TOOLCALL_SUITE, TOOLCALL_CATEGORIES, gradeToolCall, type ToolDef } from "@contracts/toolcallSuite";

const jobs = new Map<number, { cancelled: boolean }>();
export function requestToolCallStop(id: number) {
  const j = jobs.get(id);
  if (j) j.cancelled = true;
}

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/+$/, "")}${path}`;
}

async function chatWithTools(
  cfg: EndpointConfig,
  prompt: string,
  tools: ToolDef[],
  maxTokens: number,
  temperature: number,
) {
  const res = await fetch(joinUrl(cfg.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "user", content: prompt }],
      tools,
      tool_choice: "auto",
      max_tokens: maxTokens,
      temperature,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json() as Promise<any>;
}

export interface ToolCallRunConfig {
  endpoint: EndpointConfig;
  caseIds: string[];
  maxTokens: number;
  temperature: number;
}

export async function startToolCallRun(config: ToolCallRunConfig): Promise<number> {
  const db = getDb();
  const cases = TOOLCALL_SUITE.filter((c) => config.caseIds.includes(c.id));
  if (cases.length === 0) {
    throw new Error(`没有匹配的题目：传入的 caseIds 与题库不符`);
  }
  const name = `工具调用测评 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "toolcall", name, status: "running", total: cases.length, progress: 0, config,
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

export async function resumeToolCallRun(runId: number) {
  if (jobs.has(runId)) return;
  const db = getDb();
  const rows = await db.select().from(benchRuns).where(eq(benchRuns.id, runId));
  const r = rows[0];
  if (!r || r.status !== "running" || r.type !== "toolcall") return;
  const config = r.config as ToolCallRunConfig;
  const job = { cancelled: false };
  jobs.set(runId, job);
  void execute(runId, config, job).catch(async (e) => {
    await db.update(benchRuns).set({ status: "failed", error: String(e), finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
  });
}

async function execute(runId: number, config: ToolCallRunConfig, job: { cancelled: boolean }) {
  const db = getDb();
  const startedAt = Date.now();
  // 幂等护栏：跳过已完成的题目
  const existingLabels = new Set(
    (await db.select({ label: benchItems.label }).from(benchItems).where(eq(benchItems.runId, runId))).map((i) => i.label),
  );
  let progress = existingLabels.size;
  if (progress > 0) await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
  const cases = TOOLCALL_SUITE.filter(
    (c) => config.caseIds.includes(c.id) && !existingLabels.has(`${c.categoryLabel} · ${c.id}`),
  );

  for (const tc of cases) {
    if (job.cancelled) break;
    const base = {
      runId, kind: tc.category,
      label: `${tc.categoryLabel} · ${tc.id}`,
      difficulty: tc.categoryLabel,
      prompt: tc.prompt,
      expected: `调用 ${tc.expect.functionName}（参数校验）`,
    };
    const t0 = performance.now();
    try {
      const resp = await chatWithTools(config.endpoint, tc.prompt, tc.tools, config.maxTokens, config.temperature);
      const totalMs = Math.round(performance.now() - t0);
      const msg = resp?.choices?.[0]?.message;
      const toolCalls = msg?.tool_calls ?? [];
      const g = gradeToolCall(toolCalls, tc.expect);
      await db.insert(benchItems).values({
        ...base,
        answer: JSON.stringify(toolCalls, null, 2) || msg?.content || null,
        reasoning: msg?.reasoning ?? null,
        passed: g.passed,
        gradeDetail: g.detail,
        totalMs,
        promptTokens: resp?.usage?.prompt_tokens ?? null,
        completionTokens: resp?.usage?.completion_tokens ?? null,
      });
    } catch (e) {
      await db.insert(benchItems).values({
        ...base, passed: false, gradeDetail: "请求失败",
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
  const passed = items.filter((i) => i.passed).length;
  const categories = TOOLCALL_CATEGORIES.map((cat) => {
    const ci = items.filter((i) => i.kind === cat.key);
    const cp = ci.filter((i) => i.passed).length;
    return { key: cat.key, label: cat.label, total: ci.length, passed: cp, score: ci.length ? Math.round((cp / ci.length) * 100) : 0 };
  }).filter((c) => c.total > 0);

  const summary: ToolCallSummary = {
    total: items.length, passed,
    accuracy: items.length ? Math.round((passed / items.length) * 100) : 0,
    categories,
    durationMs: Date.now() - startedAt,
  };
  await db.update(benchRuns).set({ status: "completed", summary: summary as never, finishedAt: new Date() }).where(eq(benchRuns.id, runId));
  jobs.delete(runId);
}
