import { useState } from "react";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { CheckCircle2, XCircle, ChevronDown, ChevronRight } from "lucide-react";
import type {
  BenchItemDTO,
  BenchRunDTO,
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCompareSummary,
  PerfSummary,
  QualitySummary,
  StabilitySummary,
  ToolCallSummary,
} from "@contracts/types";
import { CODE_PROBLEMS } from "@contracts/codeSuite";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fmtInt, fmtMs, fmtTps, scoreColor } from "@/lib/format";

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

function AnswerCell({ item }: { item: BenchItemDTO }) {
  const [open, setOpen] = useState(false);
  if (!item.answer && !item.error) return <span className="text-muted-foreground">—</span>;
  return (
    <div>
      <button
        className="flex items-center gap-1 text-xs text-primary hover:underline"
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {open ? "收起" : "查看回答"}
      </button>
      {open && (
        <div className="mt-2 max-w-xl space-y-2">
          {item.error && (
            <div className="rounded bg-destructive/10 p-2 text-xs text-destructive whitespace-pre-wrap">
              错误：{item.error}
            </div>
          )}
          {item.answer && (
            <div className="rounded bg-muted p-2 text-xs whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
              {item.answer}
            </div>
          )}
          {item.reasoning && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                推理过程（{fmtInt(item.reasoningTokens)} tokens）
              </summary>
              <div className="mt-1 rounded bg-muted/50 p-2 whitespace-pre-wrap break-words max-h-48 overflow-y-auto text-muted-foreground">
                {item.reasoning}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

function QualityResults({
  summary,
  items,
}: {
  summary: QualitySummary;
  items: BenchItemDTO[];
}) {
  const radarData = summary.categories.map((c) => ({
    category: c.label,
    得分: c.score,
  }));
  const sorted = [...items].sort((a, b) => a.id - b.id);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="col-span-2 md:col-span-1">
          <CardContent className="pt-5 pb-4">
            <div className="text-xs text-muted-foreground">综合得分</div>
            <div className={`mt-1 text-3xl font-bold tabular-nums ${scoreColor(summary.score)}`}>
              {summary.score}
              <span className="text-sm font-normal text-muted-foreground"> / 100</span>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              通过 {summary.passed} / {summary.total} 题
            </div>
          </CardContent>
        </Card>
        <StatCard label="平均首 Token 延迟" value={fmtMs(summary.avgTtftMs)} />
        <StatCard label="平均响应时间" value={fmtMs(summary.avgTotalMs)} />
        <StatCard label="平均解码速度" value={fmtTps(summary.avgTps)} />
        <StatCard
          label="总输出 Tokens"
          value={fmtInt(summary.totalTokens)}
          sub={`总耗时 ${fmtMs(summary.durationMs)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">能力维度雷达</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="hsl(var(--border))" />
                  <PolarAngleAxis dataKey="category" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                  <Radar name="得分" dataKey="得分" stroke="#6366f1" fill="#6366f1" fillOpacity={0.35} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 space-y-1">
              {summary.categories.map((c) => (
                <div key={c.key} className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{c.label}</span>
                  <span className="tabular-nums">
                    {c.passed}/{c.total} · <span className={scoreColor(c.score)}>{c.score}分</span>
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">逐题明细</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">结果</TableHead>
                  <TableHead>题目</TableHead>
                  <TableHead>难度</TableHead>
                  <TableHead>判分说明</TableHead>
                  <TableHead className="text-right">TTFT</TableHead>
                  <TableHead className="text-right">耗时</TableHead>
                  <TableHead className="text-right">速度</TableHead>
                  <TableHead>回答</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      {item.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-500" />
                      )}
                    </TableCell>
                    <TableCell className="min-w-40">
                      <div className="text-xs font-medium">{item.label}</div>
                      <div className="text-xs text-muted-foreground line-clamp-2">{item.prompt}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">{item.difficulty ?? "—"}</Badge>
                    </TableCell>
                    <TableCell className="max-w-48 text-xs text-muted-foreground">
                      {item.gradeDetail ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.ttftMs)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.totalMs)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtTps(item.decodeTps)}</TableCell>
                    <TableCell><AnswerCell item={item} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function PerfResults({
  summary,
  items,
}: {
  summary: PerfSummary;
  items: BenchItemDTO[];
}) {
  const latencyItems = items.filter((i) => i.kind === "latency");
  const stressItems = items.filter((i) => i.kind === "stress" && !i.error);
  const chartData = latencyItems.map((i, idx) => ({
    name: `第${idx + 1}轮`,
    TTFT: Math.round(i.ttftMs ?? 0),
    总耗时: Math.round(i.totalMs ?? 0),
    解码速度: i.decodeTps ?? 0,
  }));

  return (
    <div className="space-y-4">
      {summary.latency && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard
              label="平均首 Token 延迟 (TTFT)"
              value={fmtMs(summary.latency.avgTtftMs)}
              sub={`P50 ${fmtMs(summary.latency.p50TtftMs)} · P95 ${fmtMs(summary.latency.p95TtftMs)}`}
            />
            <StatCard
              label="平均完整响应时间"
              value={fmtMs(summary.latency.avgTotalMs)}
              sub={`P50 ${fmtMs(summary.latency.p50TotalMs)} · P95 ${fmtMs(summary.latency.p95TotalMs)}`}
            />
            <StatCard
              label="平均解码速度"
              value={fmtTps(summary.latency.avgTps)}
              sub={`${summary.latency.minTps} ~ ${summary.latency.maxTps} tok/s`}
            />
            <StatCard
              label="平均输出长度"
              value={`${fmtInt(summary.latency.avgCompletionTokens)} tokens`}
              sub={`成功 ${summary.latency.succeeded}/${summary.latency.rounds} 轮`}
            />
          </div>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">各轮次延迟与速度</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="ms" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="tps" orientation="right" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar yAxisId="ms" dataKey="TTFT" fill="#6366f1" name="TTFT (ms)" />
                    <Bar yAxisId="ms" dataKey="总耗时" fill="#22d3ee" name="总耗时 (ms)" />
                    <Bar yAxisId="tps" dataKey="解码速度" fill="#34d399" name="解码速度 (tok/s)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {summary.prefill && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">长文本预填充（Prefill）</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">输入长度</span>
                <span className="tabular-nums">{fmtInt(summary.prefill.promptTokens)} tokens</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">首 Token 延迟</span>
                <span className="tabular-nums">{fmtMs(summary.prefill.ttftMs)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">预填充速度</span>
                <span className="tabular-nums font-semibold text-emerald-400">
                  {fmtInt(summary.prefill.prefillTps)} tok/s
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {summary.stress && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                并发吞吐压测（并发 {summary.stress.concurrency}）
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">总吞吐</span>
                <span className="tabular-nums font-semibold text-emerald-400">
                  {fmtInt(summary.stress.throughputTps)} tok/s
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">请求速率</span>
                <span className="tabular-nums">{summary.stress.qps} req/s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">成功率</span>
                <span className="tabular-nums">
                  {summary.stress.succeeded}/{summary.stress.requests}
                  {summary.stress.failed > 0 && (
                    <span className="text-red-400">（失败 {summary.stress.failed}）</span>
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">平均 / P50 / P95 延迟</span>
                <span className="tabular-nums">
                  {fmtMs(summary.stress.avgLatencyMs)} / {fmtMs(summary.stress.p50LatencyMs)} /{" "}
                  {fmtMs(summary.stress.p95LatencyMs)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">平均 TTFT</span>
                <span className="tabular-nums">{fmtMs(summary.stress.avgTtftMs)}</span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {stressItems.length > 1 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">并发请求延迟分布</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stressItems.map((i, idx) => ({
                    name: `#${idx + 1}`,
                    延迟: Math.round(i.totalMs ?? 0),
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="延迟" fill="#a78bfa" name="请求延迟 (ms)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function CodeResults({
  summary,
  items,
}: {
  summary: CodeSummary;
  items: BenchItemDTO[];
}) {
  // 按题目聚合样本通过率
  const problemStats = CODE_PROBLEMS.map((p) => {
    const samples = items.filter((i) => i.kind === p.id);
    const passed = samples.filter((i) => i.passed).length;
    return {
      name: p.name,
      difficulty: p.difficulty,
      samples: samples.length,
      passed,
      rate: samples.length ? Math.round((passed / samples.length) * 100) : 0,
    };
  }).filter((p) => p.samples > 0);

  const sorted = [...items].sort((a, b) => a.id - b.id);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card className="col-span-2 md:col-span-1">
          <CardContent className="pt-5 pb-4">
            <div className="text-xs text-muted-foreground">pass@1（代码正确率）</div>
            <div className={`mt-1 text-3xl font-bold tabular-nums ${scoreColor(summary.pass1)}`}>
              {summary.pass1}
              <span className="text-sm font-normal text-muted-foreground">%</span>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {summary.passedSamples}/{summary.totalSamples} 个样本通过
            </div>
          </CardContent>
        </Card>
        <StatCard
          label={`pass@${summary.samplesPerProblem}（任一样本通过）`}
          value={`${summary.passk}%`}
          sub={summary.byDifficulty
            .map((d) => `${d.difficulty} ${d.solved}/${d.problems}`)
            .join(" · ")}
        />
        <StatCard label="平均首 Token 延迟" value={fmtMs(summary.avgTtftMs)} />
        <StatCard label="平均解码速度" value={fmtTps(summary.avgTps)} />
        <StatCard label="测评总耗时" value={fmtMs(summary.durationMs)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">各题目通过率</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={problemStats} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={90}
                    tick={{ fontSize: 10 }}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(var(--card))",
                      border: "1px solid hsl(var(--border))",
                      fontSize: 12,
                    }}
                    formatter={(v: number, _n: string, item: { payload?: { passed?: number; samples?: number } }) => [
                      `${v}%（${item?.payload?.passed}/${item?.payload?.samples} 样本）`,
                      "通过率",
                    ]}
                  />
                  <Bar dataKey="rate" fill="#34d399" name="通过率 (%)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">逐样本明细</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">结果</TableHead>
                  <TableHead>题目</TableHead>
                  <TableHead>难度</TableHead>
                  <TableHead>判定说明</TableHead>
                  <TableHead className="text-right">TTFT</TableHead>
                  <TableHead className="text-right">耗时</TableHead>
                  <TableHead className="text-right">速度</TableHead>
                  <TableHead>生成的代码</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      {item.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-500" />
                      )}
                    </TableCell>
                    <TableCell className="min-w-32 text-xs font-medium">{item.label}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-xs ${
                          item.difficulty === "困难"
                            ? "border-red-500/40 text-red-400"
                            : item.difficulty === "中等"
                              ? "border-amber-500/40 text-amber-400"
                              : ""
                        }`}
                      >
                        {item.difficulty ?? "—"}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-56 text-xs text-muted-foreground">
                      <div>{item.gradeDetail ?? "—"}</div>
                      {item.error && (
                        <div className="mt-1 rounded bg-destructive/10 p-1.5 text-[10px] text-destructive/90 whitespace-pre-wrap break-all max-h-20 overflow-y-auto">
                          {item.error}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.ttftMs)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.totalMs)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{fmtTps(item.decodeTps)}</TableCell>
                    <TableCell><AnswerCell item={item} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function CapacityResults({ summary }: { summary: CapacitySummary & { note?: string } }) {
  return (
    <div className="space-y-4">
      {summary.note && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200/90">
          {summary.note}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="建议最大并发" value={`${summary.recommendedConcurrency} 人`} sub="满足延迟阈值内最大吞吐" />
        <StatCard label="峰值总吞吐" value={`${summary.peakThroughputTps} tok/s`} sub={`并发 ${summary.peakConcurrency} 档`} />
        <StatCard label="吞吐饱和拐点" value={summary.saturationConcurrency ? `并发 ${summary.saturationConcurrency}` : "未达到"} />
        <StatCard label="延迟拐点" value={summary.kneeConcurrency ? `并发 ${summary.kneeConcurrency}` : "未出现"} />
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">各并发档数据</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-center">并发</TableHead>
                <TableHead className="text-center">成功/总数</TableHead>
                <TableHead className="text-center">总吞吐</TableHead>
                <TableHead className="text-center">平均TTFT</TableHead>
                <TableHead className="text-center">P95延迟</TableHead>
                <TableHead className="text-center">每用户tok/s</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.steps.map((s) => (
                <TableRow key={s.concurrency}>
                  <TableCell className="text-center font-medium tabular-nums">{s.concurrency}</TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{s.succeeded}/{s.requests}</TableCell>
                  <TableCell className="text-center tabular-nums text-emerald-400 font-medium">{s.throughputTps} tok/s</TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{(s.avgTtftMs / 1000).toFixed(2)}s</TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{(s.p95LatencyMs / 1000).toFixed(1)}s</TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{s.avgPerUserTps}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function LongCtxResults({ summary, items }: { summary: LongCtxSummary; items: BenchItemDTO[] }) {
  const sorted = [...items].sort((a, b) => a.id - b.id);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="检索准确率" value={`${summary.accuracy}%`} sub={`${summary.passed}/${summary.total} 组合命中`} />
        <StatCard label="全通过最大长度" value={summary.maxLenFullyPassed > 0 ? `${(summary.maxLenFullyPassed / 1000).toFixed(0)}K` : "—"} />
        <StatCard label="平均 TTFT" value={fmtMs(summary.avgTtftMs)} />
        <StatCard label="测评耗时" value={`${(summary.durationMs / 60000).toFixed(1)} 分钟`} />
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">逐组合明细</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">结果</TableHead>
                <TableHead>组合</TableHead>
                <TableHead>输入Tokens</TableHead>
                <TableHead>判分</TableHead>
                <TableHead className="text-right">TTFT</TableHead>
                <TableHead className="text-right">耗时</TableHead>
                <TableHead>回答</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    {item.passed ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-red-500" />}
                  </TableCell>
                  <TableCell className="text-xs font-medium">{item.label}</TableCell>
                  <TableCell className="tabular-nums text-xs">{fmtInt(item.promptTokens)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{item.gradeDetail}</TableCell>
                  <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.ttftMs)}</TableCell>
                  <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.totalMs)}</TableCell>
                  <TableCell><AnswerCell item={item} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function StabilityResults({ summary }: { summary: StabilitySummary }) {
  // 兼容旧数据：avgSimilarity 曾以 0~1 小数存储，现统一为百分数
  const simPct = (v: number) => (v <= 1 ? Math.round(v * 100) : v);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          label="整体一致性"
          value={`${summary.overallConsistency}%`}
          sub={`${summary.n} 次重复 · temperature=${summary.temperature}`}
        />
        <StatCard label="完全一致率" value={`${summary.exactMatchRate}%`} sub="所有样本完全相同的比例" />
        <StatCard label="平均相似度" value={`${simPct(summary.avgSimilarity)}%`} sub="逐样本两两文本相似度" />
        <StatCard label="测评耗时" value={fmtMs(summary.durationMs)} sub={`${summary.promptCount} 个 Prompt`} />
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">各 Prompt 一致性明细</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Prompt</TableHead>
                <TableHead className="text-center">不同答案数</TableHead>
                <TableHead className="text-center">完全一致率</TableHead>
                <TableHead className="text-center">平均相似度</TableHead>
                <TableHead className="text-center">一致性得分</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.results.map((r, idx) => (
                <TableRow key={idx}>
                  <TableCell className="max-w-96">
                    <div className="text-xs line-clamp-2">{r.prompt}</div>
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer text-primary hover:underline">查看 {r.samples.length} 个样本</summary>
                      <div className="mt-1 space-y-1.5">
                        {r.samples.map((s, i) => (
                          <div key={i} className="rounded bg-muted p-2 whitespace-pre-wrap break-words max-h-32 overflow-y-auto text-muted-foreground">
                            <span className="font-medium text-foreground/70">#{i + 1}：</span>{s.answer || "(空)"}
                          </div>
                        ))}
                      </div>
                    </details>
                  </TableCell>
                  <TableCell className="text-center tabular-nums">
                    <span className={r.distinctAnswers === 1 ? "text-emerald-400 font-medium" : "text-amber-400"}>
                      {r.distinctAnswers}
                    </span>
                  </TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{r.exactMatchRate}%</TableCell>
                  <TableCell className="text-center tabular-nums text-xs">{simPct(r.avgSimilarity)}%</TableCell>
                  <TableCell className="text-center">
                    <Badge variant={r.consistencyScore >= 90 ? "default" : r.consistencyScore >= 60 ? "secondary" : "destructive"} className="tabular-nums">
                      {r.consistencyScore}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function ToolCallResults({
  summary,
  items,
}: {
  summary: ToolCallSummary;
  items: BenchItemDTO[];
}) {
  const sorted = [...items].sort((a, b) => a.id - b.id);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="col-span-2 md:col-span-1">
          <CardContent className="pt-5 pb-4">
            <div className="text-xs text-muted-foreground">调用准确率</div>
            <div className={`mt-1 text-3xl font-bold tabular-nums ${scoreColor(summary.accuracy)}`}>
              {summary.accuracy}
              <span className="text-sm font-normal text-muted-foreground">%</span>
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">通过 {summary.passed} / {summary.total} 题</div>
          </CardContent>
        </Card>
        {summary.categories.map((c) => (
          <StatCard key={c.key} label={c.label} value={`${c.score}%`} sub={`${c.passed}/${c.total} 通过`} />
        ))}
        <StatCard label="测评耗时" value={fmtMs(summary.durationMs)} />
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">逐题明细</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">结果</TableHead>
                <TableHead>题目</TableHead>
                <TableHead>分类</TableHead>
                <TableHead>判分说明</TableHead>
                <TableHead className="text-right">耗时</TableHead>
                <TableHead>调用内容</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    {item.passed ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-red-500" />}
                  </TableCell>
                  <TableCell className="min-w-40">
                    <div className="text-xs font-medium">{item.label}</div>
                    <div className="text-xs text-muted-foreground line-clamp-2">{item.prompt}</div>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="text-xs">{item.difficulty ?? "—"}</Badge></TableCell>
                  <TableCell className="max-w-56 text-xs text-muted-foreground">
                    {item.gradeDetail ?? "—"}
                    {item.error && <div className="mt-1 text-destructive/90">{item.error}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs">{fmtMs(item.totalMs)}</TableCell>
                  <TableCell><AnswerCell item={item} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function ModelCompareResults({ summary }: { summary: ModelCompareSummary }) {
  const bestScore = Math.max(...summary.endpoints.map((e) => e.score));
  // 同名模型加序号区分（如两个端点都部署 glm-5.2）——预先计算，避免渲染期计数漂移
  const nameCount = new Map<string, number>();
  summary.endpoints.forEach((e) => nameCount.set(e.model, (nameCount.get(e.model) ?? 0) + 1));
  const nameSeq = new Map<string, number>();
  const displayNames = new Map<string, string>();
  summary.endpoints.forEach((e) => {
    if ((nameCount.get(e.model) ?? 0) <= 1) {
      displayNames.set(e.endpointId, e.model);
    } else {
      const seq = (nameSeq.get(e.model) ?? 0) + 1;
      nameSeq.set(e.model, seq);
      displayNames.set(e.endpointId, `${e.model} #${seq}`);
    }
  });
  const displayName = (e: { endpointId: string }) => displayNames.get(e.endpointId) ?? "";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {summary.endpoints.map((e) => (
          <Card key={e.endpointId}>
            <CardContent className="pt-5 pb-4">
              <div className="flex items-center justify-between">
                <div className="text-xs text-muted-foreground truncate">{displayName(e)}</div>
                {e.score === bestScore && summary.endpoints.length > 1 && (
                  <Badge className="text-[10px]">最优</Badge>
                )}
              </div>
              <div className={`mt-1 text-2xl font-bold tabular-nums ${scoreColor(e.score)}`}>
                {e.score}<span className="text-sm font-normal text-muted-foreground"> / 100</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                {e.passed}/{e.total} 题 · {fmtMs(e.avgTotalMs)}{e.avgTps != null && ` · ${fmtTps(e.avgTps)}`}
              </div>
            </CardContent>
          </Card>
        ))}
        <StatCard label="测评耗时" value={`${(summary.durationMs / 60000).toFixed(1)} 分钟`} sub={`${summary.caseCount} 道题 × ${summary.endpoints.length} 端点`} />
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">逐题对比矩阵</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>题目</TableHead>
                {summary.endpoints.map((e) => (
                  <TableHead key={e.endpointId} className="text-center min-w-32">{displayName(e)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.rows.map((row) => (
                <TableRow key={row.caseId}>
                  <TableCell className="max-w-64">
                    <div className="text-xs font-medium">{row.categoryLabel}</div>
                    <div className="text-xs text-muted-foreground line-clamp-2">{row.prompt}</div>
                  </TableCell>
                  {row.cells.map((cell) => (
                    <TableCell key={cell.endpointId} className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {cell.passed === null ? (
                          <span className="text-xs text-muted-foreground">失败</span>
                        ) : cell.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-500" />
                        )}
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {(cell.totalMs / 1000).toFixed(1)}s
                        </span>
                      </div>
                      {cell.error && <div className="mt-0.5 text-[10px] text-destructive/80">{cell.error}</div>}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export default function RunResults({
  run,
  items,
}: {
  run: BenchRunDTO;
  items: BenchItemDTO[];
}) {
  if (run.status !== "completed" || !run.summary) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          {run.status === "running" && `测评进行中：${run.progress}/${run.total}`}
          {run.status === "failed" && `测评失败：${run.error ?? "未知错误"}`}
          {run.status === "stopped" && "测评已被手动停止，未生成汇总结果。"}
          {run.status === "pending" && "排队等待中…"}
        </CardContent>
      </Card>
    );
  }
  if (run.type === "quality") {
    return <QualityResults summary={run.summary as QualitySummary} items={items} />;
  }
  if (run.type === "code") {
    return <CodeResults summary={run.summary as CodeSummary} items={items} />;
  }
  if (run.type === "capacity") {
    return <CapacityResults summary={run.summary as CapacitySummary & { note?: string }} />;
  }
  if (run.type === "longctx") {
    return <LongCtxResults summary={run.summary as LongCtxSummary} items={items} />;
  }
  if (run.type === "stability") {
    return <StabilityResults summary={run.summary as StabilitySummary} />;
  }
  if (run.type === "toolcall") {
    return <ToolCallResults summary={run.summary as ToolCallSummary} items={items} />;
  }
  if (run.type === "modelcompare") {
    return <ModelCompareResults summary={run.summary as ModelCompareSummary} />;
  }
  return <PerfResults summary={run.summary as PerfSummary} items={items} />;
}
