import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2, Plus, Trash2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type { BenchItemDTO, BenchRunDTO } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import RunResults from "@/components/RunResults";
import { toast } from "sonner";

const DEFAULT_PROMPTS = [
  "用一句话解释什么是量子纠缠。",
  "请写出一个三位数，要求百位是 3，十位是 5，个位是 7。",
  "中国的首都是哪里？请直接回答城市名。",
];

export default function StabilityBench() {
  const [prompts, setPrompts] = useState<string[]>(DEFAULT_PROMPTS);
  const [n, setN] = useState(5);
  const [temperature, setTemperature] = useState(0);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);

  const utils = trpc.useUtils();

  // 恢复进行中的测评
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "stability" && (r.status === "running" || r.status === "pending"),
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

  const startMut = trpc.runs.startStability.useMutation({
    onSuccess: (d) => {
      setActiveRunId(d.runId);
      toast.success("稳定性测评已启动");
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

  const validPrompts = prompts.map((p) => p.trim()).filter(Boolean);

  const progressPct = useMemo(
    () => (run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0),
    [run],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">稳定性 / 一致性测评</CardTitle>
          <p className="text-xs text-muted-foreground">
            对同一 Prompt 重复请求 N 次，统计输出一致率。即使 temperature=0，
            推理服务也可能因并行调度、浮点不确定性等原因产生输出漂移——本测评量化部署的确定性水平。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">测试 Prompt 列表（{validPrompts.length} 条）</Label>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPrompts((prev) => [...prev, ""])}
                disabled={prompts.length >= 8}
              >
                <Plus className="mr-1 h-3 w-3" /> 添加
              </Button>
            </div>
            {prompts.map((p, idx) => (
              <div key={idx} className="flex gap-2">
                <Textarea
                  className="min-h-10 text-sm"
                  rows={1}
                  placeholder={`Prompt #${idx + 1}`}
                  value={p}
                  onChange={(e) =>
                    setPrompts((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  disabled={prompts.length <= 1}
                  onClick={() => setPrompts((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">重复次数 N（2~10）</Label>
              <Input
                type="number"
                className="w-24"
                value={n}
                onChange={(e) => setN(Number(e.target.value))}
                min={2}
                max={10}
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
            <div className="space-y-1">
              <Label className="text-xs">max_tokens</Label>
              <Input
                type="number"
                className="w-28"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                min={64}
                max={4096}
              />
            </div>
            <Button
              disabled={validPrompts.length === 0 || isRunning || startMut.isPending}
              onClick={() =>
                startMut.mutate({
                  prompts: validPrompts,
                  n: Math.min(10, Math.max(2, n)),
                  temperature,
                  maxTokens,
                })
              }
            >
              {startMut.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              开始测评（{validPrompts.length} 条 × {n} 次）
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
