import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type { BenchItemDTO, BenchRunDTO } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import RunResults from "@/components/RunResults";
import { toast } from "sonner";

export default function PerfBench() {
  const [latencyRounds, setLatencyRounds] = useState(5);
  const [includePrefill, setIncludePrefill] = useState(true);
  const [stressConcurrency, setStressConcurrency] = useState(4);
  const [stressRequests, setStressRequests] = useState(16);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);

  const utils = trpc.useUtils();

  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "perf" && (r.status === "running" || r.status === "pending"),
    );
    if (running) setActiveRunId(running.id);
  }, [runsQuery.data, activeRunId]);

  const runQuery = trpc.runs.get.useQuery(
    { runId: activeRunId! },
    {
      enabled: activeRunId !== null,
      refetchInterval: (q) =>
        q.state.data?.run.status === "running" || q.state.data?.run.status === "pending"
          ? 1500
          : false,
    },
  );

  const startMut = trpc.runs.startPerf.useMutation({
    onSuccess: (d) => {
      setActiveRunId(d.runId);
      toast.success("性能压测已启动");
    },
    onError: (e) => toast.error(`启动失败：${e.message}`),
  });
  const stopMut = trpc.runs.stop.useMutation({
    onSuccess: () => {
      toast.info("已请求停止");
      utils.runs.get.invalidate();
    },
  });

  const run = runQuery.data?.run as BenchRunDTO | undefined;
  const items = (runQuery.data?.items ?? []) as BenchItemDTO[];
  const isRunning = run?.status === "running" || run?.status === "pending";

  const totalSteps =
    latencyRounds + (includePrefill ? 1 : 0) + (stressRequests > 0 ? stressRequests : 0);
  const progressPct = useMemo(
    () => (run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0),
    [run],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">性能与效率压测</CardTitle>
          <p className="text-xs text-muted-foreground">
            三个阶段：① 延迟与解码速度（串行多轮，测 TTFT / 响应时间 / tok/s）；②
            长文本预填充（约 3k tokens 输入，测 prefill 速度）；③ 并发吞吐压测（测总吞吐、QPS、延迟分位数、成功率）。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">延迟测试轮数</Label>
              <Input
                type="number"
                className="w-24"
                min={0}
                max={50}
                value={latencyRounds}
                onChange={(e) => setLatencyRounds(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">max_tokens / 请求</Label>
              <Input
                type="number"
                className="w-28"
                min={128}
                max={32768}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <Switch checked={includePrefill} onCheckedChange={setIncludePrefill} />
              <Label className="text-xs">长文本预填充测试</Label>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-4 rounded-lg border p-3">
            <div className="space-y-1">
              <Label className="text-xs">并发数</Label>
              <Select
                value={String(stressConcurrency)}
                onValueChange={(v) => setStressConcurrency(Number(v))}
              >
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 4, 8, 16, 32].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} 并发
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">总请求数</Label>
              <Input
                type="number"
                className="w-28"
                min={0}
                max={500}
                value={stressRequests}
                onChange={(e) => setStressRequests(Number(e.target.value))}
              />
            </div>
            <div className="pb-2 text-xs text-muted-foreground">
              压测会真实消耗模型算力，请根据部署规格合理设置并发
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              disabled={totalSteps === 0 || isRunning || startMut.isPending}
              onClick={() =>
                startMut.mutate({
                  latencyRounds,
                  maxTokens,
                  includePrefill,
                  stressConcurrency,
                  stressRequests,
                  temperature: 0.6,
                  latencyPrompt: "",
                })
              }
            >
              {startMut.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              开始压测（共 {totalSteps} 步）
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
              <div className="text-xs text-muted-foreground">
                已完成 {run.progress}/{run.total}
                {run.progress > latencyRounds + (includePrefill ? 1 : 0)
                  ? " · 并发压测阶段"
                  : run.progress > latencyRounds
                    ? " · 预填充阶段"
                    : " · 延迟测试阶段"}
              </div>
            </div>
          )}
          <RunResults run={run} items={items} />
        </div>
      )}
    </div>
  );
}
