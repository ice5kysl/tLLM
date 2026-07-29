import { useEffect, useMemo, useState } from "react";
import { Play, Square, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { QUALITY_SUITE, QUALITY_CATEGORIES } from "@contracts/suite";
import type { BenchItemDTO, BenchRunDTO, EndpointProfile } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import RunResults from "@/components/RunResults";
import { toast } from "sonner";

let seq = 0;
function newId() {
  return `ep-${Date.now()}-${seq++}`;
}

export default function ModelCompare() {
  const [endpoints, setEndpoints] = useState<EndpointProfile[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(QUALITY_SUITE.map((c) => c.id)),
  );
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.6);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);

  const utils = trpc.useUtils();

  // 加载已保存的端点列表
  const endpointsQuery = trpc.settings.listEndpoints.useQuery();
  useEffect(() => {
    if (loaded || !endpointsQuery.data) return;
    setEndpoints(endpointsQuery.data as EndpointProfile[]);
    setChecked(new Set((endpointsQuery.data as EndpointProfile[]).map((e) => e.id)));
    setLoaded(true);
  }, [endpointsQuery.data, loaded]);

  // 恢复进行中的测评
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  useEffect(() => {
    if (activeRunId !== null) return;
    const running = runsQuery.data?.find(
      (r) => r.type === "modelcompare" && (r.status === "running" || r.status === "pending"),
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

  const saveMut = trpc.settings.saveEndpoints.useMutation({
    onSuccess: () => toast.success("端点列表已保存"),
    onError: (e) => toast.error(`保存失败：${e.message}`),
  });
  const startMut = trpc.runs.startModelCompare.useMutation({
    onSuccess: (d) => {
      setActiveRunId(d.runId);
      toast.success("多模型对比已启动");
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

  const checkedEndpoints = endpoints.filter((e) => checked.has(e.id));

  const updateEndpoint = (id: string, patch: Partial<EndpointProfile>) => {
    setEndpoints((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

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
      {/* 端点管理 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">对比端点（勾选 2~4 个参与对比）</CardTitle>
          <p className="text-xs text-muted-foreground">
            支持 GLM 不同版本、或 GLM 与 Qwen 等不同模型的横向对比。
            端点列表可保存，下次打开自动恢复。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {endpoints.map((ep) => (
            <div key={ep.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5">
              <Checkbox
                checked={checked.has(ep.id)}
                onCheckedChange={(v) =>
                  setChecked((prev) => {
                    const next = new Set(prev);
                    if (v) next.add(ep.id);
                    else next.delete(ep.id);
                    return next;
                  })
                }
              />
              <Input
                className="w-28 text-xs"
                placeholder="显示名"
                value={ep.name}
                onChange={(e) => updateEndpoint(ep.id, { name: e.target.value })}
              />
              <Input
                className="w-52 text-xs"
                placeholder="Base URL（含 /v1）"
                value={ep.baseUrl}
                onChange={(e) => updateEndpoint(ep.id, { baseUrl: e.target.value })}
              />
              <Input
                className="w-40 text-xs"
                type="password"
                placeholder="API Key"
                value={ep.apiKey}
                onChange={(e) => updateEndpoint(ep.id, { apiKey: e.target.value })}
              />
              <Input
                className="w-32 text-xs"
                placeholder="模型名"
                value={ep.model}
                onChange={(e) => updateEndpoint(ep.id, { model: e.target.value })}
              />
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto shrink-0"
                disabled={endpoints.length <= 1}
                onClick={() => {
                  setEndpoints((prev) => prev.filter((e) => e.id !== ep.id));
                  setChecked((prev) => {
                    const next = new Set(prev);
                    next.delete(ep.id);
                    return next;
                  });
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={endpoints.length >= 4}
              onClick={() => {
                const ep: EndpointProfile = {
                  id: newId(),
                  name: `端点 ${endpoints.length + 1}`,
                  baseUrl: "",
                  apiKey: "",
                  model: "",
                };
                setEndpoints((prev) => [...prev, ep]);
                setChecked((prev) => new Set(prev).add(ep.id));
              }}
            >
              <Plus className="mr-1 h-3 w-3" /> 添加端点
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={endpoints.length === 0 || saveMut.isPending}
              onClick={() => saveMut.mutate(endpoints)}
            >
              <Save className="mr-1 h-3 w-3" /> 保存端点列表
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 题库选择 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">对比题库（复用质量测评基准集）</CardTitle>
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
                max={16384}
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
              disabled={
                checkedEndpoints.length < 2 ||
                selected.size === 0 ||
                isRunning ||
                startMut.isPending
              }
              onClick={() =>
                startMut.mutate({
                  endpoints: checkedEndpoints.map((e) => ({
                    baseUrl: e.baseUrl,
                    apiKey: e.apiKey,
                    model: e.model,
                  })),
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
              开始对比（{checkedEndpoints.length} 端点 × {selected.size} 题）
            </Button>
            {checkedEndpoints.length < 2 && (
              <span className="text-xs text-muted-foreground">至少勾选 2 个端点</span>
            )}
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
                已完成 {run.progress}/{run.total} · 各端点逐题并行请求，结果实时写入
              </div>
            </div>
          )}
          <RunResults run={run} items={items} />
        </div>
      )}
    </div>
  );
}
