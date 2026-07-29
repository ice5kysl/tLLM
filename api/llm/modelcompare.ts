import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { benchItems, benchRuns } from "@db/schema";
import type {
  EndpointConfig,
  ModelCompareRow,
  ModelCompareSummary,
} from "@contracts/types";
import { QUALITY_SUITE } from "@contracts/suite";
import { grade } from "./graders";
import { chatStream } from "./client";

const jobs = new Map<number, { cancelled: boolean }>();
export function requestModelCompareStop(id: number) {
  const j = jobs.get(id);
  if (j) j.cancelled = true;
}

export interface ModelCompareConfig {
  endpoints: EndpointConfig[];
  caseIds: string[];
  maxTokens: number;
  temperature: number;
}

export async function startModelCompareRun(config: ModelCompareConfig): Promise<number> {
  const db = getDb();
  const cases = QUALITY_SUITE.filter((c) => config.caseIds.includes(c.id));
  const total = cases.length * config.endpoints.length;
  const name = `多模型对比 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
  const [res] = await db.insert(benchRuns).values({
    type: "modelcompare",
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

async function execute(runId: number, config: ModelCompareConfig, job: { cancelled: boolean }) {
  const db = getDb();
  const startedAt = Date.now();
  let progress = 0;
  const cases = QUALITY_SUITE.filter((c) => config.caseIds.includes(c.id));
  const rows: ModelCompareRow[] = [];

  for (const qc of cases) {
    if (job.cancelled) break;
    const cells: ModelCompareRow["cells"] = [];
    // 各模型并行跑同一题
    await Promise.all(
      config.endpoints.map(async (ep, epIdx) => {
        const epId = `ep${epIdx}`;
        const base = {
          runId, kind: `${qc.id}@${epId}`,
          label: `${qc.id} · ${ep.model}`,
          difficulty: qc.difficulty, prompt: qc.prompt, expected: qc.expectedDesc,
        };
        try {
          const m = await chatStream(ep, [{ role: "user", content: qc.prompt }], {
            maxTokens: config.maxTokens, temperature: config.temperature,
          });
          const g = grade(qc.grader, m.content);
          cells.push({
            endpointId: epId, model: ep.model, passed: g.passed, answer: m.content,
            totalMs: m.totalMs, decodeTps: m.decodeTps, error: null,
          });
          await db.insert(benchItems).values({
            ...base, answer: m.content || null, passed: g.passed, gradeDetail: g.detail,
            ttftMs: m.ttftMs, totalMs: m.totalMs, completionTokens: m.completionTokens, decodeTps: m.decodeTps,
          });
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e);
          cells.push({ endpointId: epId, model: ep.model, passed: null, answer: "", totalMs: 0, decodeTps: null, error: err });
          await db.insert(benchItems).values({ ...base, passed: false, gradeDetail: "请求失败", error: err });
        }
        progress += 1;
        await db.update(benchRuns).set({ progress }).where(eq(benchRuns.id, runId));
      }),
    );
    rows.push({
      caseId: qc.id, category: qc.category, categoryLabel: qc.categoryLabel, prompt: qc.prompt, cells,
    });
  }

  if (job.cancelled) {
    await db.update(benchRuns).set({ status: "stopped", finishedAt: new Date() }).where(eq(benchRuns.id, runId));
    jobs.delete(runId);
    return;
  }

  const endpoints = config.endpoints.map((ep, epIdx) => {
    const epId = `ep${epIdx}`;
    const cells = rows.flatMap((r) => r.cells).filter((c) => c.endpointId === epId);
    const valid = cells.filter((c) => c.passed !== null);
    const passed = valid.filter((c) => c.passed).length;
    const tpss = valid.map((c) => c.decodeTps).filter((v): v is number => v != null);
    return {
      endpointId: epId, model: ep.model,
      total: valid.length, passed,
      score: valid.length ? Math.round((passed / valid.length) * 100) : 0,
      avgTotalMs: valid.length ? Math.round(valid.reduce((a, c) => a + c.totalMs, 0) / valid.length) : 0,
      avgTps: tpss.length ? Math.round((tpss.reduce((a, b) => a + b, 0) / tpss.length) * 10) / 10 : null,
    };
  });

  const summary: ModelCompareSummary = {
    caseCount: rows.length, endpoints, rows, durationMs: Date.now() - startedAt,
  };
  await db.update(benchRuns).set({ status: "completed", summary: summary as never, finishedAt: new Date() }).where(eq(benchRuns.id, runId));
  jobs.delete(runId);
}
