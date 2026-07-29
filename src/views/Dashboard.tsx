import { useEffect, useState } from "react";
import { Activity, Gauge, Award, Clock, ArrowRight, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import {
  RUN_TYPE_LABEL,
  type BenchRunDTO,
  type CodeSummary,
  type ConnectionTestResult,
  type PerfSummary,
  type QualitySummary,
} from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fmtInt, fmtMs, fmtTime, fmtTps, scoreColor } from "@/lib/format";

export default function Dashboard({ onNavigate }: { onNavigate: (v: string) => void }) {
  const [conn, setConn] = useState<ConnectionTestResult | null>(null);
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 5000 });
  const endpointQuery = trpc.settings.getEndpoint.useQuery();
  const testMut = trpc.connection.test.useMutation({
    onSuccess: setConn,
    onError: () => setConn({ ok: false, latencyMs: 0, models: [], maxModelLen: null, error: "请求失败" }),
  });

  useEffect(() => {
    testMut.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runs = (runsQuery.data ?? []) as BenchRunDTO[];
  const latestQuality = runs.find((r) => r.type === "quality" && r.status === "completed");
  const latestPerf = runs.find((r) => r.type === "perf" && r.status === "completed");
  const runningCount = runs.filter((r) => r.status === "running" || r.status === "pending").length;

  const qSummary = latestQuality?.summary as QualitySummary | undefined;
  const pSummary = latestPerf?.summary as PerfSummary | undefined;

  return (
    <div className="space-y-4">
      {/* 顶部状态卡片 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Activity className="h-3.5 w-3.5" /> 服务连接状态
            </div>
            <div className="mt-1.5 text-lg font-semibold">
              {conn === null ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : conn.ok ? (
                <span className="text-emerald-400">已连接</span>
              ) : (
                <span className="text-red-400">连接失败</span>
              )}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {conn?.ok
                ? `${endpointQuery.data?.model ?? ""} · ${conn.latencyMs}ms`
                : "请检查「连接配置」"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Award className="h-3.5 w-3.5" /> 最新质量得分
            </div>
            <div className={`mt-1.5 text-lg font-semibold tabular-nums ${qSummary ? scoreColor(qSummary.score) : ""}`}>
              {qSummary ? `${qSummary.score} / 100` : "—"}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {qSummary ? `通过 ${qSummary.passed}/${qSummary.total} 题` : "尚未进行质量测评"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Gauge className="h-3.5 w-3.5" /> 最新性能指标
            </div>
            <div className="mt-1.5 text-lg font-semibold tabular-nums">
              {pSummary?.latency ? fmtTps(pSummary.latency.avgTps) : "—"}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {pSummary?.latency
                ? `TTFT ${fmtMs(pSummary.latency.avgTtftMs)}${pSummary.stress ? ` · 吞吐 ${fmtInt(pSummary.stress.throughputTps)} tok/s` : ""}`
                : "尚未进行性能压测"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> 测评记录
            </div>
            <div className="mt-1.5 text-lg font-semibold tabular-nums">{runs.length} 次</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {runningCount > 0 ? `${runningCount} 个测评进行中` : "无进行中的测评"}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 快捷入口 */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            key: "quality",
            title: "质量测评",
            desc: "16 道内置基准题，覆盖数学、逻辑、常识、代码、指令遵循、中文理解 6 大维度，自动判分。",
          },
          {
            key: "code",
            title: "代码测评",
            desc: "HumanEval 风格：生成的代码真实执行测试断言，输出 pass@1 / pass@k 正确率。",
          },
          {
            key: "perf",
            title: "性能压测",
            desc: "测量 TTFT、响应时间、解码速度、预填充速度与并发吞吐，支持自定义并发数压测。",
          },
          {
            key: "quick",
            title: "快速测试",
            desc: "发送任意 prompt，实时查看响应内容与首 Token 延迟、token 用量等指标。",
          },
        ].map((c) => (
          <Card key={c.key} className="transition-colors hover:border-primary/50">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{c.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground leading-relaxed">{c.desc}</p>
              <Button
                variant="link"
                className="mt-1 h-auto p-0 text-xs"
                onClick={() => onNavigate(c.key)}
              >
                立即前往 <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 最近记录 */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">最近测评</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {runs.length === 0 && (
            <div className="py-6 text-center text-xs text-muted-foreground">
              暂无测评记录
            </div>
          )}
          {runs.slice(0, 6).map((r) => (
            <button
              key={r.id}
              onClick={() => onNavigate("history")}
              className="flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50"
            >
              <Badge variant="outline" className="shrink-0">{RUN_TYPE_LABEL[r.type]}</Badge>
              <span className="flex-1 truncate text-xs">{r.name}</span>
              <span className="text-xs text-muted-foreground">
                {r.status === "completed"
                  ? r.type === "quality" && r.summary
                    ? `${(r.summary as QualitySummary).score} 分`
                    : r.type === "code" && r.summary
                      ? `pass@1 ${(r.summary as CodeSummary).pass1}%`
                      : r.type === "perf" && (r.summary as PerfSummary)?.latency
                        ? `${(r.summary as PerfSummary).latency!.avgTps} tok/s`
                        : "已完成"
                  : r.status === "running"
                    ? `${r.progress}/${r.total}`
                    : r.status}
              </span>
              <span className="hidden text-xs text-muted-foreground md:inline">
                {fmtTime(r.createdAt)}
              </span>
            </button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
