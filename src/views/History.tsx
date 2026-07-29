import { useState } from "react";
import { Trash2, Eye, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import {
  RUN_STATUS_LABEL,
  RUN_TYPE_LABEL,
  type BenchItemDTO,
  type BenchRunDTO,
  type CapacitySummary,
  type CodeSummary,
  type LongCtxSummary,
  type ModelCompareSummary,
  type PerfSummary,
  type QualitySummary,
  type StabilitySummary,
  type ToolCallSummary,
} from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import RunResults from "@/components/RunResults";
import { fmtTime, scoreColor } from "@/lib/format";
import { toast } from "sonner";

function statusVariant(status: string) {
  if (status === "completed") return "secondary" as const;
  if (status === "running" || status === "pending") return "default" as const;
  return "destructive" as const;
}

function keyMetric(run: BenchRunDTO): string {
  if (run.status !== "completed" || !run.summary) return "—";
  if (run.type === "quality") {
    const s = run.summary as QualitySummary;
    return `${s.score} 分（${s.passed}/${s.total}）`;
  }
  if (run.type === "code") {
    const s = run.summary as CodeSummary;
    return `pass@1 ${s.pass1}% · pass@${s.samplesPerProblem} ${s.passk}%`;
  }
  if (run.type === "capacity") {
    const s = run.summary as CapacitySummary;
    return `峰值吞吐 ${s.peakThroughputTps} tok/s · 建议并发 ${s.recommendedConcurrency} 人`;
  }
  if (run.type === "longctx") {
    const s = run.summary as LongCtxSummary;
    return `准确率 ${s.accuracy}% · 全通过 ${s.maxLenFullyPassed > 0 ? `${(s.maxLenFullyPassed / 1000).toFixed(0)}K` : "—"}`;
  }
  if (run.type === "stability") {
    const s = run.summary as StabilitySummary;
    return `一致性 ${s.overallConsistency}% · 完全一致率 ${s.exactMatchRate}%`;
  }
  if (run.type === "toolcall") {
    const s = run.summary as ToolCallSummary;
    return `准确率 ${s.accuracy}%（${s.passed}/${s.total}）`;
  }
  if (run.type === "modelcompare") {
    const s = run.summary as ModelCompareSummary;
    return s.endpoints.map((e) => `${e.model} ${e.score}分`).join(" · ");
  }
  const s = run.summary as PerfSummary;
  const parts: string[] = [];
  if (s.latency) parts.push(`TTFT ${Math.round(s.latency.avgTtftMs)}ms`);
  if (s.latency) parts.push(`${s.latency.avgTps} tok/s`);
  if (s.stress) parts.push(`吞吐 ${s.stress.throughputTps} tok/s`);
  return parts.join(" · ") || "—";
}

export default function History() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const runsQuery = trpc.runs.list.useQuery(undefined, { refetchInterval: 4000 });
  const detailQuery = trpc.runs.get.useQuery(
    { runId: selectedId! },
    {
      enabled: selectedId !== null,
      refetchInterval: (q) =>
        q.state.data?.run.status === "running" ? 1500 : false,
    },
  );
  const removeMut = trpc.runs.remove.useMutation({
    onSuccess: () => {
      toast.success("已删除");
      if (selectedId) setSelectedId(null);
      utils.runs.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const runs = (runsQuery.data ?? []) as BenchRunDTO[];
  const detail = detailQuery.data;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">历史测评报告</CardTitle>
          <p className="text-xs text-muted-foreground">
            所有测评记录持久化保存在云端数据库，可随时回看对比。
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {runs.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              暂无测评记录，先去「质量测评」或「性能压测」跑一次吧。
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>名称</TableHead>
                  <TableHead>类型</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>进度</TableHead>
                  <TableHead>关键指标</TableHead>
                  <TableHead>开始时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.id} className={selectedId === r.id ? "bg-muted/40" : ""}>
                    <TableCell className="text-sm">{r.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{RUN_TYPE_LABEL[r.type]}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(r.status)}>
                        {RUN_STATUS_LABEL[r.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular-nums text-xs">
                      {r.progress}/{r.total}
                    </TableCell>
                    <TableCell
                      className={`text-xs tabular-nums ${
                        r.type === "quality" && r.summary
                          ? scoreColor((r.summary as QualitySummary).score)
                          : r.type === "code" && r.summary
                            ? scoreColor((r.summary as CodeSummary).pass1)
                            : ""
                      }`}
                    >
                      {keyMetric(r)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {fmtTime(r.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedId(r.id)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={removeMut.isPending || r.status === "running"}
                          onClick={() => removeMut.mutate({ runId: r.id })}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 详情抽屉 */}
      <Sheet open={selectedId !== null} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto p-6">
          <SheetHeader className="pb-4">
            <SheetTitle className="flex items-center gap-2 text-base">
              {detail?.run.name ?? "报告详情"}
              {detail && (
                <Badge variant="outline">{RUN_TYPE_LABEL[detail.run.type]}</Badge>
              )}
            </SheetTitle>
          </SheetHeader>
          {detailQuery.isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : detail ? (
            <RunResults
              run={detail.run as BenchRunDTO}
              items={(detail.items ?? []) as BenchItemDTO[]}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
