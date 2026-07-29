import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { QUALITY_SUITE, QUALITY_CATEGORIES } from "@contracts/suite";
import type { BenchItemDTO, BenchRunDTO } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import RunResults from "@/components/RunResults";
import { toast } from "sonner";

export default function QualityBench() {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(QUALITY_SUITE.map((c) => c.id)),
  );
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.6);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);

  const utils = trpc.useUtils();

  // 恢复进行中的测评
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "quality" && (r.status === "running" || r.status === "pending"),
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

  const startMut = trpc.runs.startQuality.useMutation({
    onSuccess: (d) => {
      setActiveRunId(d.runId);
      toast.success("质量测评已启动");
    },
    onError: (e) => toast.error(`启动失败：${e.message}`),
  });
  const stopMut = trpc.runs.stop.useMutation({
    onSuccess: () => {
      toast.info("已请求停止测评");
      utils.runs.get.invalidate();
    },
  });

  const run = runQuery.data?.run as BenchRunDTO | undefined;
  const items = (runQuery.data?.items ?? []) as BenchItemDTO[];
  const isRunning = run?.status === "running" || run?.status === "pending";

  const toggleCase = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleCategory = (key: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      QUALITY_SUITE.filter((c) => c.category === key).forEach((c) => {
        if (on) next.add(c.id);
        else next.delete(c.id);
      });
      return next;
    });
  };

  const progressPct = useMemo(
    () => (run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0),
    [run],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">质量测评基准集</CardTitle>
          <p className="text-xs text-muted-foreground">
            内置 {QUALITY_SUITE.length} 道题，覆盖 {QUALITY_CATEGORIES.length} 大能力维度。
            每题自动判分，同时记录 TTFT、响应时间与解码速度。推理模型建议 max_tokens 不低于 4096。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {QUALITY_CATEGORIES.map((cat) => {
              const cases = QUALITY_SUITE.filter((c) => c.category === cat.key);
              const allOn = cases.every((c) => selected.has(c.id));
              return (
                <div key={cat.key} className="rounded-lg border p-3">
                  <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <Checkbox
                      checked={allOn}
                      onCheckedChange={(v) => toggleCategory(cat.key, !!v)}
                    />
                    {cat.label}
                    <Badge variant="secondary" className="ml-auto text-xs">
                      {cases.filter((c) => selected.has(c.id)).length}/{cases.length}
                    </Badge>
                  </label>
                  <div className="mt-2 space-y-1">
                    {cases.map((c) => (
                      <label
                        key={c.id}
                        className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer"
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={selected.has(c.id)}
                          onCheckedChange={() => toggleCase(c.id)}
                        />
                        <span className="line-clamp-1">
                          <span className="text-foreground/70">{c.id}</span> · {c.prompt}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">max_tokens</Label>
              <Input
                type="number"
                className="w-28"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                min={256}
                max={32768}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">temperature</Label>
              <Input
                type="number"
                className="w-24"
                step={0.1}
                min={0}
                max={2}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
              />
            </div>
            <Button
              disabled={selected.size === 0 || isRunning || startMut.isPending}
              onClick={() =>
                startMut.mutate({
                  caseIds: Array.from(selected),
                  maxTokens,
                  temperature,
                })
              }
            >
              {startMut.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              开始测评（{selected.size} 题）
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
                已完成 {run.progress}/{run.total} · 结果实时写入，可随时切换页面
              </div>
            </div>
          )}
          <RunResults run={run} items={items} />
        </div>
      )}
    </div>
  );
}
