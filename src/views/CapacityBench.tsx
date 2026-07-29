import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2, Info } from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { trpc } from "@/providers/trpc";
import type { BenchRunDTO, CapacitySummary } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className={`mt-1 text-xl font-semibold tabular-nums ${accent ?? ""}`}>{value}</div>
        {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export default function CapacityBench() {
  const [stepsText, setStepsText] = useState("1,2,4,8,16,32");
  const [requestsPerStep, setRequestsPerStep] = useState(8);
  const [maxTokens, setMaxTokens] = useState(256);
  const [ttftThreshold, setTtftThreshold] = useState(5000);
  const [latencyThreshold, setLatencyThreshold] = useState(30000);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);

  const utils = trpc.useUtils();
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "capacity" && (r.status === "running" || r.status === "pending"),
    );
    if (running) setActiveRunId(running.id);
  }, [runsQuery.data, activeRunId]);

  const runQuery = trpc.runs.get.useQuery(
    { runId: activeRunId! },
    {
      enabled: activeRunId !== null,
      refetchInterval: (q) =>
        q.state.data?.run.status === "running" || q.state.data?.run.status === "pending" ? 1500 : false,
    },
  );

  const startMut = trpc.runs.startCapacity.useMutation({
    onSuccess: (d) => { setActiveRunId(d.runId); toast.success("容量压测已启动"); },
    onError: (e) => toast.error(`启动失败：${e.message}`),
  });
  const stopMut = trpc.runs.stop.useMutation({
    onSuccess: () => { toast.info("已请求停止"); utils.runs.get.invalidate(); },
  });

  const run = runQuery.data?.run as BenchRunDTO | undefined;
  const isRunning = run?.status === "running" || run?.status === "pending";
  const summary = (run?.summary ?? null) as (CapacitySummary & { note?: string }) | null;

  const steps = useMemo(() => {
    return stepsText.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0 && n <= 256);
  }, [stepsText]);

  const totalTasks = steps.length * requestsPerStep;
  const progressPct = run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0;

  const chartData = summary?.steps.map((s) => ({
    name: `${s.concurrency}`,
    总吞吐: s.throughputTps,
    P95延迟: Math.round(s.p95LatencyMs / 100) / 10,
    平均TTFT: Math.round(s.avgTtftMs / 100) / 10,
    每用户速度: s.avgPerUserTps,
  })) ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">并发容量压测（找并发极限）</CardTitle>
          <p className="text-xs text-muted-foreground">
            按并发阶梯逐级加压，测量每档的总吞吐、TTFT、P95 延迟与错误率，自动识别吞吐饱和拐点与延迟拐点，
            给出「可支撑的最大同时使用人数」建议。当出现错误率超标或吞吐饱和 + 延迟恶化时会自动提前停止。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">并发阶梯（逗号分隔）</Label>
              <Input className="w-48" value={stepsText} onChange={(e) => setStepsText(e.target.value)} placeholder="1,2,4,8,16,32" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">每档请求数</Label>
              <Input type="number" className="w-24" min={1} max={100} value={requestsPerStep} onChange={(e) => setRequestsPerStep(Number(e.target.value))} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">max_tokens/请求</Label>
              <Input type="number" className="w-24" min={64} max={4096} value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4 rounded-lg border p-3">
            <div className="space-y-1">
              <Label className="text-xs">TTFT 可接受上限 (ms)</Label>
              <Input type="number" className="w-28" value={ttftThreshold} onChange={(e) => setTtftThreshold(Number(e.target.value))} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">P95 延迟可接受上限 (ms)</Label>
              <Input type="number" className="w-28" value={latencyThreshold} onChange={(e) => setLatencyThreshold(Number(e.target.value))} />
            </div>
            <div className="flex items-center gap-1.5 pb-2 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5" /> 超过阈值的并发档判定为「体验不可接受」，用于圈定可用并发上限
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              disabled={steps.length === 0 || isRunning || startMut.isPending}
              onClick={() =>
                startMut.mutate({
                  steps, requestsPerStep, maxTokens, temperature: 0.2, prompt: "",
                  ttftThresholdMs: ttftThreshold, latencyThresholdMs: latencyThreshold, maxErrorRatePct: 5,
                })
              }
            >
              {startMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
              开始容量压测（{totalTasks} 个请求）
            </Button>
            {isRunning && (
              <Button variant="destructive" onClick={() => run && stopMut.mutate({ runId: run.id })}>
                <Square className="mr-2 h-4 w-4" /> 停止
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {run && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-medium">{run.name}</h3>
            <Badge variant={isRunning ? "default" : "secondary"}>
              {isRunning ? "运行中" : run.status === "completed" ? "已完成" : run.status}
            </Badge>
          </div>
          {isRunning && (
            <div className="space-y-1">
              <Progress value={progressPct} />
              <div className="text-xs text-muted-foreground">已完成 {run.progress}/{run.total}</div>
            </div>
          )}
        </div>
      )}

      {summary && (
        <div className="space-y-4">
          {summary.note && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200/90">
              {summary.note}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="建议最大并发（同时使用人数）"
              value={`${summary.recommendedConcurrency} 人`}
              sub={`P95 ≤ ${summary.latencyThresholdMs / 1000}s · TTFT ≤ ${summary.ttftThresholdMs / 1000}s 内`}
              accent="text-emerald-400"
            />
            <StatCard
              label="峰值总吞吐"
              value={`${summary.peakThroughputTps} tok/s`}
              sub={`出现在并发 ${summary.peakConcurrency} 档`}
            />
            <StatCard
              label="吞吐饱和拐点"
              value={summary.saturationConcurrency ? `并发 ${summary.saturationConcurrency}` : "未达到"}
              sub="吞吐达到峰值 95% 的最小并发"
            />
            <StatCard
              label="延迟拐点"
              value={summary.kneeConcurrency ? `并发 ${summary.kneeConcurrency}` : "未出现"}
              sub={`P95 超过 ${summary.latencyThresholdMs / 1000}s 的首个并发档`}
              accent={summary.kneeConcurrency ? "text-amber-400" : ""}
            />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">并发阶梯曲线：吞吐 vs 延迟</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} label={{ value: "并发数", position: "insideBottomRight", fontSize: 11 }} />
                    <YAxis yAxisId="tps" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="lat" orientation="right" tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line yAxisId="tps" type="monotone" dataKey="总吞吐" stroke="#34d399" strokeWidth={2} name="总吞吐 (tok/s)" />
                    <Line yAxisId="tps" type="monotone" dataKey="每用户速度" stroke="#a78bfa" strokeDasharray="5 5" name="每用户解码 (tok/s)" />
                    <Line yAxisId="lat" type="monotone" dataKey="P95延迟" stroke="#f59e0b" strokeWidth={2} name="P95 延迟 (s)" />
                    <Line yAxisId="lat" type="monotone" dataKey="平均TTFT" stroke="#38bdf8" name="平均 TTFT (s)" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">各并发档详细数据</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-center">并发</TableHead>
                    <TableHead className="text-center">成功/总数</TableHead>
                    <TableHead className="text-center">总吞吐 tok/s</TableHead>
                    <TableHead className="text-center">QPS</TableHead>
                    <TableHead className="text-center">平均TTFT</TableHead>
                    <TableHead className="text-center">P50延迟</TableHead>
                    <TableHead className="text-center">P95延迟</TableHead>
                    <TableHead className="text-center">每用户 tok/s</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.steps.map((s) => {
                    const overLatency = s.p95LatencyMs > summary.latencyThresholdMs;
                    const overTtft = s.avgTtftMs > summary.ttftThresholdMs;
                    return (
                      <TableRow key={s.concurrency} className={overLatency ? "bg-red-500/5" : ""}>
                        <TableCell className="text-center font-medium tabular-nums">{s.concurrency}</TableCell>
                        <TableCell className="text-center tabular-nums text-xs">
                          {s.succeeded}/{s.requests}
                          {s.failed > 0 && <span className="text-red-400"> ({s.failed}失败)</span>}
                        </TableCell>
                        <TableCell className="text-center tabular-nums font-medium text-emerald-400">{s.throughputTps}</TableCell>
                        <TableCell className="text-center tabular-nums text-xs">{s.qps}</TableCell>
                        <TableCell className={`text-center tabular-nums text-xs ${overTtft ? "text-amber-400" : ""}`}>
                          {(s.avgTtftMs / 1000).toFixed(2)}s
                        </TableCell>
                        <TableCell className="text-center tabular-nums text-xs">{(s.p50LatencyMs / 1000).toFixed(1)}s</TableCell>
                        <TableCell className={`text-center tabular-nums text-xs ${overLatency ? "text-red-400 font-medium" : ""}`}>
                          {(s.p95LatencyMs / 1000).toFixed(1)}s
                        </TableCell>
                        <TableCell className="text-center tabular-nums text-xs">{s.avgPerUserTps}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
