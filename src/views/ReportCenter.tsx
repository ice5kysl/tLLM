import { useState } from "react";
import { useNavigate } from "react-router";
import { Plus, FileText, Trash2, Eye, Loader2, FolderOpen } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type { ReportDTO } from "@contracts/types";
import type { Conclusion } from "@/lib/report";
import { GRADE_DESC } from "@/lib/report";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { fmtTime, scoreColor } from "@/lib/format";
import { toast } from "sonner";

function statusBadge(status: string) {
  if (status === "completed") return <Badge variant="secondary">已完成</Badge>;
  if (status === "running" || status === "pending") return <Badge>测评中</Badge>;
  if (status === "failed") return <Badge variant="destructive">失败</Badge>;
  return <Badge variant="outline">已停止</Badge>;
}

export default function ReportCenter() {
  const navigate = useNavigate();
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const listQuery = trpc.assessments.list.useQuery(undefined, { refetchInterval: 5000 });
  const removeMut = trpc.assessments.remove.useMutation({
    onSuccess: () => {
      toast.success("报告已删除");
      setDeleteId(null);
      utils.assessments.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const reports = (listQuery.data ?? []) as ReportDTO[];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5 pb-4">
          <div>
            <div className="text-sm font-medium">测评报告存档</div>
            <p className="text-xs text-muted-foreground">
              新建一次完整测评（选择测评对象与测评点），自动执行全套测评并生成正式报告保存；
              报告可随时回看，并导出 PDF / Word / Markdown。
            </p>
          </div>
          <Button onClick={() => navigate("/report/new")}>
            <Plus className="mr-2 h-4 w-4" /> 新建测评任务
          </Button>
        </CardContent>
      </Card>

      {listQuery.isLoading ? (
        <Card><CardContent className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></CardContent></Card>
      ) : reports.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <FolderOpen className="h-10 w-10 text-muted-foreground/50" />
            <div className="text-sm text-muted-foreground">暂无测评报告</div>
            <Button variant="outline" onClick={() => navigate("/report/new")}>
              <Plus className="mr-2 h-4 w-4" /> 新建第一份测评报告
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {reports.map((r) => {
            const conclusion = (r.conclusion ?? null) as Conclusion | null;
            const secs = (r.config as { sections?: Record<string, boolean> })?.sections ?? {};
            const secLabels = [
              secs.quality && "质量", secs.code && "代码", secs.toolcall && "工具调用",
              secs.stability && "稳定性", secs.longctx && "长上下文",
              secs.perf && "性能", secs.capacity && "容量",
            ].filter(Boolean);
            return (
              <Card key={r.id} className="transition-colors hover:border-primary/40">
                <CardContent className="flex flex-wrap items-center gap-4 pt-4 pb-4">
                  <div className="rounded-lg bg-indigo-500/10 p-2.5">
                    <FileText className="h-5 w-5 text-indigo-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{r.title}</span>
                      {statusBadge(r.status)}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>{r.reportNo}</span>
                      {r.client && <span>委托：{r.client}</span>}
                      <span>模块：{secLabels.join(" / ") || "—"}</span>
                      <span>{fmtTime(r.createdAt)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    {r.status === "running" || r.status === "pending" ? (
                      <div className="text-right text-xs text-muted-foreground">
                        <div className="tabular-nums">{r.progress}/{r.total}</div>
                        <div className="max-w-32 truncate">{r.currentStage}</div>
                      </div>
                    ) : conclusion ? (
                      <div className="text-right">
                        <div className={`text-xl font-bold tabular-nums ${scoreColor(conclusion.overallScore)}`}>
                          {conclusion.overallScore}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {conclusion.overallGrade} · {GRADE_DESC[conclusion.overallGrade]}
                        </div>
                      </div>
                    ) : null}
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/report/${r.id}`)}>
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm" variant="ghost" className="text-destructive"
                        disabled={r.status === "running"}
                        onClick={() => setDeleteId(r.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AlertDialog open={deleteId !== null} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除报告</AlertDialogTitle>
            <AlertDialogDescription>
              确定要删除这份测评报告吗？报告及其结论将被移除（关联的原始测评记录保留）。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteId && removeMut.mutate({ id: deleteId })}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
