import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2, AlertTriangle } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { CODE_PROBLEMS, CODE_DIFFICULTIES } from "@contracts/codeSuite";
import type { BenchItemDTO, BenchRunDTO } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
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

export default function CodeBench() {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(CODE_PROBLEMS.map((p) => p.id)),
  );
  const [samples, setSamples] = useState(1);
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.2);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);

  const utils = trpc.useUtils();

  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "code" && (r.status === "running" || r.status === "pending"),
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

  const startMut = trpc.runs.startCode.useMutation({
    onSuccess: (d) => {
      setActiveRunId(d.runId);
      toast.success("代码测评已启动");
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

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleDiff = (diff: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      CODE_PROBLEMS.filter((p) => p.difficulty === diff).forEach((p) => {
        if (on) next.add(p.id);
        else next.delete(p.id);
      });
      return next;
    });
  };

  const totalTasks = selected.size * samples;
  const progressPct = useMemo(
    () => (run && run.total > 0 ? Math.round((run.progress / run.total) * 100) : 0),
    [run],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">代码能力测评（HumanEval 风格）</CardTitle>
          <p className="text-xs text-muted-foreground">
            模型生成的代码会在服务端真实执行，通过全部断言测试才算通过——测的是「代码能不能跑对」，
            而不是「看起来像不像代码」。提高采样次数可获得 pass@k 指标（k 次采样中至少通过一次）。
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            {CODE_DIFFICULTIES.map((diff) => {
              const problems = CODE_PROBLEMS.filter((p) => p.difficulty === diff);
              const allOn = problems.every((p) => selected.has(p.id));
              return (
                <div key={diff} className="rounded-lg border p-3">
                  <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                    <Checkbox
                      checked={allOn}
                      onCheckedChange={(v) => toggleDiff(diff, !!v)}
                    />
                    {diff}
                    <Badge variant="secondary" className="ml-auto text-xs">
                      {problems.filter((p) => selected.has(p.id)).length}/{problems.length}
                    </Badge>
                  </label>
                  <div className="mt-2 space-y-1.5">
                    {problems.map((p) => (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer"
                      >
                        <Checkbox
                          checked={selected.has(p.id)}
                          onCheckedChange={() => toggle(p.id)}
                        />
                        <span className="text-foreground/80">{p.name}</span>
                        <code className="text-[10px] text-muted-foreground/70">
                          {p.signature}
                        </code>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">每题采样次数（pass@k 的 k）</Label>
              <Select value={String(samples)} onValueChange={(v) => setSamples(Number(v))}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n} 次
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">max_tokens</Label>
              <Input
                type="number"
                className="w-28"
                min={512}
                max={32768}
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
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
                  problemIds: Array.from(selected),
                  samples,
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
              开始测评（{totalTasks} 个任务）
            </Button>
            {isRunning && (
              <Button variant="destructive" onClick={() => run && stopMut.mutate({ runId: run.id })}>
                <Square className="mr-2 h-4 w-4" /> 停止
              </Button>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200/90">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              生成的代码将在服务端隔离临时目录中执行（10 秒超时，执行后即删除）。推理模型建议
              max_tokens 不低于 4096；temperature 建议 0.2（代码任务通常用低温采样）。
            </span>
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
                已完成 {run.progress}/{run.total} · 代码实时生成并执行验证
              </div>
            </div>
          )}
          <RunResults run={run} items={items} />
        </div>
      )}
    </div>
  );
}
