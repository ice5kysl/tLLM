import { useMemo, useState } from "react";
import { ArrowLeft, Printer, FileDown, FileText, Loader2, Square, Pencil, Check, Plus, X } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type {
  BenchItemDTO,
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCapabilities,
  PerfSummary,
  QualitySummary,
  ReportDTO,
  StabilitySummary,
  ToolCallSummary,
} from "@contracts/types";
import type { Conclusion } from "@/lib/report";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ReportDocument from "@/components/ReportDocument";
import { toast } from "sonner";

function downloadBlob(content: BlobPart, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function base64ToBlob(base64: string, type: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export default function ReportDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const reportQuery = trpc.assessments.get.useQuery(
    { id },
    {
      refetchInterval: (q) =>
        q.state.data?.status === "running" || q.state.data?.status === "pending" ? 2000 : false,
    },
  );
  const exportQuery = trpc.assessments.exportData.useQuery(
    { id },
    { enabled: reportQuery.data?.status === "completed" },
  );

  const utils = trpc.useUtils();
  const stopMut = trpc.assessments.stop.useMutation({
    onSuccess: () => {
      toast.info("已停止测评（正在执行的子任务会一并终止）");
      utils.assessments.get.invalidate();
      utils.assessments.list.invalidate();
    },
  });
  const docxMut = trpc.assessments.exportDocx.useMutation({
    onSuccess: (d) => {
      const blob = base64ToBlob(d.base64, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = d.filename; a.click();
      URL.revokeObjectURL(url);
      toast.success("Word 文档已导出");
    },
    onError: (e) => toast.error(`导出失败：${e.message}`),
  });

  const report = reportQuery.data as ReportDTO | null | undefined;
  const isRunning = report?.status === "running" || report?.status === "pending";
  const progressPct = report && report.total > 0 ? Math.round((report.progress / report.total) * 100) : 0;

  // 编辑模式
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Conclusion | null>(null);
  const [metaDraft, setMetaDraft] = useState<{ client: string; org: string; tester: string; reviewer: string; environment: string } | null>(null);
  const saveMut = trpc.assessments.updateConclusion.useMutation({
    onSuccess: () => {
      toast.success("报告已保存修改");
      setEditing(false);
      utils.assessments.get.invalidate();
      utils.assessments.exportData.invalidate();
    },
    onError: (e) => toast.error(`保存失败：${e.message}`),
  });

  const exportData = exportQuery.data;
  const capabilities = (report?.capabilities ?? null) as ModelCapabilities | null;
  const conclusion = (editing && draft ? draft : (report?.conclusion ?? null)) as Conclusion | null;

  const startEdit = () => {
    setDraft(JSON.parse(JSON.stringify(report?.conclusion)) as Conclusion);
    setMetaDraft({
      client: report?.client ?? "",
      org: report?.org ?? "",
      tester: report?.tester ?? "",
      reviewer: report?.reviewer ?? "",
      environment: report?.environment ?? "",
    });
    setEditing(true);
  };
  const saveEdit = () => {
    if (!draft) return;
    saveMut.mutate({ id, conclusion: draft as never, meta: metaDraft ?? undefined });
  };
  const updateList = (key: "findings" | "suggestions", idx: number, val: string) => {
    setDraft((d) => {
      if (!d) return d;
      const arr = [...d[key]];
      arr[idx] = val;
      return { ...d, [key]: arr };
    });
  };
  const addListItem = (key: "findings" | "suggestions") =>
    setDraft((d) => (d ? { ...d, [key]: [...d[key], ""] } : d));
  const removeListItem = (key: "findings" | "suggestions", idx: number) =>
    setDraft((d) => (d ? { ...d, [key]: d[key].filter((_, i) => i !== idx) } : d));

  const meta = useMemo(() => {
    if (!report) return null;
    const m = editing && metaDraft ? metaDraft : {
      client: report.client ?? "",
      org: report.org ?? "",
      tester: report.tester ?? "",
      reviewer: report.reviewer ?? "",
      environment: report.environment ?? "",
    };
    return {
      title: report.title,
      client: m.client,
      org: m.org,
      tester: m.tester,
      reviewer: m.reviewer,
      environment: m.environment,
      date: new Date(report.createdAt).toLocaleDateString("zh-CN"),
      reportNo: report.reportNo,
      model: (exportData?.model as string) ?? "",
    };
  }, [report, exportData, editing, metaDraft]);

  const sections = useMemo(() => {
    if (!exportData) return { quality: null, code: null, perf: null, longctx: null, toolcall: null };
    return {
      quality: exportData.quality
        ? { summary: exportData.quality.summary as QualitySummary, items: exportData.quality.items as BenchItemDTO[] }
        : null,
      code: exportData.code
        ? { summary: exportData.code.summary as CodeSummary, items: exportData.code.items as BenchItemDTO[] }
        : null,
      perf: exportData.perf
        ? { summary: exportData.perf.summary as PerfSummary, items: exportData.perf.items as BenchItemDTO[] }
        : null,
      longctx: exportData.longctx
        ? { summary: exportData.longctx.summary as LongCtxSummary, items: exportData.longctx.items as BenchItemDTO[] }
        : null,
      toolcall: exportData.toolcall
        ? { summary: exportData.toolcall.summary as ToolCallSummary, items: exportData.toolcall.items as BenchItemDTO[] }
        : null,
    };
  }, [exportData]);

  const capacitySummary = (exportData?.capacity?.summary ?? null) as CapacitySummary | null;
  const stabilitySummary = (exportData?.stability?.summary ?? null) as StabilitySummary | null;

  const downloadMarkdown = async () => {
    try {
      const data = await utils.assessments.exportMarkdown.fetch({ id });
      downloadBlob(data.markdown, data.filename, "text/markdown;charset=utf-8");
      toast.success("Markdown 已导出");
    } catch (e) {
      toast.error(`导出失败：${e instanceof Error ? e.message : e}`);
    }
  };

  if (!report) {
    return (
      <Card><CardContent className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></CardContent></Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* 操作栏（不打印） */}
      <div className="no-print flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="mr-1 h-4 w-4" /> 返回
        </Button>
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium">{report.title}</h3>
          <Badge variant={isRunning ? "default" : report.status === "completed" ? "secondary" : "destructive"}>
            {isRunning ? "测评中" : report.status === "completed" ? "已完成" : report.status === "failed" ? "失败" : "已停止"}
          </Badge>
          <span className="text-xs text-muted-foreground">{report.reportNo}</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isRunning && (
            <Button variant="destructive" size="sm" onClick={() => stopMut.mutate({ id })}>
              <Square className="mr-1 h-4 w-4" /> 停止测评
            </Button>
          )}
          {report.status === "completed" && (
            <>
              {!editing ? (
                <Button size="sm" variant="outline" onClick={startEdit}>
                  <Pencil className="mr-1 h-4 w-4" /> 编辑报告
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={saveEdit} disabled={saveMut.isPending}>
                    {saveMut.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
                    保存修改
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>取消</Button>
                </>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" disabled={docxMut.isPending}>
                    {docxMut.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileDown className="mr-1 h-4 w-4" />}
                    导出
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => window.print()}>
                    <Printer className="mr-2 h-4 w-4" /> PDF（打印另存）
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => docxMut.mutate({ id })}>
                    <FileText className="mr-2 h-4 w-4" /> Word（.docx）
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={downloadMarkdown}>
                    <FileDown className="mr-2 h-4 w-4" /> Markdown（.md）
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>

      {/* 进行中状态 */}
      {isRunning && (
        <Card className="no-print">
          <CardContent className="space-y-2 pt-5 pb-4">
            <div className="flex items-center gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              正在执行：<span className="font-medium">{report.currentStage ?? "…"}</span>
            </div>
            <Progress value={progressPct} />
            <div className="text-xs text-muted-foreground">
              已完成 {report.progress}/{report.total} 个执行单元 · 测评过程可能需要较长时间，可随时离开后再回来看结果
            </div>
          </CardContent>
        </Card>
      )}

      {report.status === "failed" && (
        <Card className="no-print"><CardContent className="pt-5 pb-4 text-sm text-destructive">测评失败：{report.error ?? "未知错误"}</CardContent></Card>
      )}
      {report.status === "stopped" && (
        <Card className="no-print"><CardContent className="pt-5 pb-4 text-sm text-muted-foreground">测评已被手动停止，部分模块可能未完成，报告基于已完成的数据生成。</CardContent></Card>
      )}

      {/* 编辑面板 */}
      {editing && draft && metaDraft && (
        <Card className="no-print border-indigo-500/40">
          <CardContent className="space-y-4 pt-5 pb-4">
            <div className="text-sm font-medium text-indigo-300">编辑报告内容（下方预览实时更新，保存后导出生效）</div>
            <div className="grid gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">综合得分</label>
                <Input type="number" value={draft.overallScore} onChange={(e) => setDraft({ ...draft, overallScore: Number(e.target.value) })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">总体评级</label>
                <Input value={draft.overallGrade} onChange={(e) => setDraft({ ...draft, overallGrade: e.target.value })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">委托单位</label>
                <Input value={metaDraft.client} onChange={(e) => setMetaDraft({ ...metaDraft, client: e.target.value })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">测评机构</label>
                <Input value={metaDraft.org} onChange={(e) => setMetaDraft({ ...metaDraft, org: e.target.value })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">部署环境</label>
                <Input value={metaDraft.environment} onChange={(e) => setMetaDraft({ ...metaDraft, environment: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">综合评价概述</label>
              <Textarea rows={3} value={draft.overview} onChange={(e) => setDraft({ ...draft, overview: e.target.value })} />
            </div>
            {(["findings", "suggestions"] as const).map((key) => (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-muted-foreground">{key === "findings" ? "主要发现" : "改进建议"}</label>
                  <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => addListItem(key)}>
                    <Plus className="mr-1 h-3 w-3" /> 添加
                  </Button>
                </div>
                {draft[key].map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="pt-2.5 text-xs text-muted-foreground">{idx + 1}.</span>
                    <Textarea rows={2} className="flex-1 text-sm" value={item} onChange={(e) => updateList(key, idx, e.target.value)} />
                    <Button size="sm" variant="ghost" className="mt-1 h-7 text-destructive" onClick={() => removeListItem(key, idx)}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 报告正文 */}
      {(report.status === "completed" || report.status === "stopped") && conclusion && meta ? (
        exportQuery.isLoading ? (
          <Card><CardContent className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></CardContent></Card>
        ) : (
          <div id="print-area">
            <ReportDocument
              meta={meta}
              quality={sections.quality}
              code={sections.code}
              perf={sections.perf}
              conclusion={conclusion}
              capabilities={capabilities}
              capacity={capacitySummary}
              longctx={sections.longctx}
              toolcall={sections.toolcall}
              stability={stabilitySummary}
            />
          </div>
        )
      ) : null}
    </div>
  );
}
