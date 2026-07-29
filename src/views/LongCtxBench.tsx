import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { LONGCTX_LENGTHS, LONGCTX_DEPTHS } from "@contracts/longctxSuite";
import type { BenchRunDTO, LongCtxSummary } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";

function HeatCell({ passed, onTitle }: { passed: boolean | null; onTitle: string }) {
  if (passed === null)
    return <div className="flex h-12 items-center justify-center rounded border border-dashed text-muted-foreground text-xs">—</div>;
  return (
    <div
      title={onTitle}
      className={`flex h-12 items-center justify-center rounded border ${
        passed ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-400" : "border-red-500/40 bg-red-500/20 text-red-400"
      }`}
    >
      {passed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
    </div>
  );
}

export default function LongCtxBench() {
  const [lengths, setLengths] = useState<Set<number>>(new Set([4000, 16000, 32000]));
  const [depths, setDepths] = useState<Set<number>>(new Set(LONGCTX_DEPTHS));
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const utils = trpc.useUtils();

  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "longctx" && (r.status === "running" || r.status === "pending"),
    );
    if (running) setActiveRunId(running.id);
  }, [runsQuery.data, activeRunId]);

  const runQuery = trpc.runs.get.useQuery(
    { runId: activeRunId! },
    {
      enabled: activeRunId !== null,
      refetchInterval: (q) =>
        q.state.data?.run.status === "running" || q.state.data?.run.status === "pending" ? 2000 : false,
    },
  );

  const startMut = trpc.runs.startLongCtx.useMutation({
    onSuccess: (d) => { setActiveRunId(d.runId); toast.success("长上下文测评已启动"); },
    onError: (e) => toast.error(`启动失败：${e.message}`),
  });
  const stopMut = trpc.runs.stop.useMutation({
    onSuccess: () => { toast.info("已请求停止"); utils.runs.get.invalidate(); },
  });

  const run = runQuery.data?.run as BenchRunDTO | undefined;
  const isRunning = run?.status === "running" || run?.status === "pending";
  const summary = (run?.summary ?? null) as LongCtxSummary | null;

  const toggle = (set: Set<number>, v: number, setter: (s: Set<number>) => void) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    setter(next);
  };

  const totalCases = lengths.size * depths.size;
  const progressPct = run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0;

  // 热力图数据
  const heatmap = useMemo(() => {
    if (!summary) return null;
    const lens = summary.byLength.map((l) => l.length);
    const deps = summary.byDepth.map((d) => d.depth);
    const map = new Map<string, boolean>();
    summary.cells.forEach((c) => map.set(`${c.contextLen}-${c.depthPct}`, c.passed));
    return { lens, deps, map };
  }, [summary]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">长上下文检索测评（大海捞针）</CardTitle>
          <p className="text-xs text-muted-foreground">
            在不同上下文长度 × 不同深度埋入一个隐藏事实（针），测模型能否准确找回——验证「标称上下文」与「实际可用上下文」的差距。
            每个组合串行执行，请耐心等待（长文本生成耗时较长）。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label className="text-xs">上下文长度档位</Label>
              <div className="flex flex-wrap gap-3">
                {LONGCTX_LENGTHS.map((l) => (
                  <label key={l.value} className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <Checkbox checked={lengths.has(l.value)} onCheckedChange={() => toggle(lengths, l.value, setLengths)} />
                    {l.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">针埋入深度（%）</Label>
              <div className="flex flex-wrap gap-3">
                {LONGCTX_DEPTHS.map((d) => (
                  <label key={d} className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <Checkbox checked={depths.has(d)} onCheckedChange={() => toggle(depths, d, setDepths)} />
                    {d}%
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              disabled={totalCases === 0 || isRunning || startMut.isPending}
              onClick={() =>
                startMut.mutate({
                  lengths: [...lengths].sort((a, b) => a - b),
                  depths: [...depths].sort((a, b) => a - b),
                  maxTokens: 2048,
                  temperature: 0.2,
                })
              }
            >
              {startMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
              开始测评（{totalCases} 个组合）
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
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card><CardContent className="pt-5 pb-4">
              <div className="text-xs text-muted-foreground">检索准确率</div>
              <div className={`mt-1 text-2xl font-bold tabular-nums ${summary.accuracy >= 80 ? "text-emerald-400" : summary.accuracy >= 60 ? "text-amber-400" : "text-red-400"}`}>
                {summary.accuracy}%
              </div>
              <div className="text-xs text-muted-foreground">{summary.passed}/{summary.total} 组合命中</div>
            </CardContent></Card>
            <Card><CardContent className="pt-5 pb-4">
              <div className="text-xs text-muted-foreground">全通过最大长度</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">
                {summary.maxLenFullyPassed > 0 ? `${(summary.maxLenFullyPassed / 1000).toFixed(0)}K` : "—"}
              </div>
              <div className="text-xs text-muted-foreground">所有深度均命中的最长上下文</div>
            </CardContent></Card>
            <Card><CardContent className="pt-5 pb-4">
              <div className="text-xs text-muted-foreground">平均 TTFT</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{summary.avgTtftMs != null ? `${(summary.avgTtftMs / 1000).toFixed(2)}s` : "—"}</div>
            </CardContent></Card>
            <Card><CardContent className="pt-5 pb-4">
              <div className="text-xs text-muted-foreground">测评总耗时</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{(summary.durationMs / 1000 / 60).toFixed(1)} 分钟</div>
            </CardContent></Card>
          </div>

          {heatmap && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">检索命中热力图（行=上下文长度，列=针深度）</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="inline-block">
                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `70px repeat(${heatmap.deps.length}, 1fr)` }}>
                    <div />
                    {heatmap.deps.map((d) => (
                      <div key={d} className="flex h-8 items-center justify-center text-xs text-muted-foreground">{d}%</div>
                    ))}
                    {heatmap.lens.map((len) => (
                      <div key={`row${len}`} className="contents">
                        <div className="flex items-center justify-end pr-2 text-xs text-muted-foreground">
                          {(len / 1000).toFixed(0)}K
                        </div>
                        {heatmap.deps.map((d) => (
                          <HeatCell
                            key={`${len}-${d}`}
                            passed={heatmap.map.has(`${len}-${d}`) ? heatmap.map.get(`${len}-${d}`)! : null}
                            onTitle={`${(len / 1000).toFixed(0)}K · 深度${d}%`}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-emerald-500/30 border border-emerald-500/40" /> 命中</span>
                  <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-red-500/30 border border-red-500/40" /> 未命中</span>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">按上下文长度统计</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {summary.byLength.map((l) => (
                  <div key={l.length} className="flex items-center gap-3 text-sm">
                    <span className="w-12 text-muted-foreground">{(l.length / 1000).toFixed(0)}K</span>
                    <div className="h-2 flex-1 rounded-full bg-muted">
                      <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${l.acc}%` }} />
                    </div>
                    <span className="w-16 text-right tabular-nums text-xs">{l.passed}/{l.total}（{l.acc}%）</span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">按埋入深度统计</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {summary.byDepth.map((d) => (
                  <div key={d.depth} className="flex items-center gap-3 text-sm">
                    <span className="w-12 text-muted-foreground">{d.depth}%</span>
                    <div className="h-2 flex-1 rounded-full bg-muted">
                      <div className="h-2 rounded-full bg-indigo-500" style={{ width: `${d.acc}%` }} />
                    </div>
                    <span className="w-16 text-right tabular-nums text-xs">{d.passed}/{d.total}（{d.acc}%）</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
