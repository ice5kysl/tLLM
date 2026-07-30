import { useState } from "react";
import { CheckCircle2, XCircle, ChevronDown, ChevronRight } from "lucide-react";
import type { BenchItemDTO } from "@contracts/types";
import { Badge } from "@/components/ui/badge";
import { fmtInt, fmtMs, fmtTps } from "@/lib/format";

function Field({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  if (children == null || children === "") return null;
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={`rounded bg-muted p-2.5 text-xs whitespace-pre-wrap break-words max-h-72 overflow-y-auto ${
          mono ? "font-mono" : ""
        }`}
      >
        {children}
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border px-2.5 py-1.5">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className="text-xs font-medium tabular-nums">{value}</div>
    </div>
  );
}

function Row({ item, index, forceOpen }: { item: BenchItemDTO; index: number; forceOpen: boolean }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = forceOpen || localOpen;
  return (
    <>
      <tr
        className="cursor-pointer border-b border-gray-200 hover:bg-gray-50"
        onClick={() => setLocalOpen(!localOpen)}
      >
        <td className="px-2 py-2 text-center text-gray-400">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </td>
        <td className="px-2 py-2 text-center tabular-nums text-gray-500">{index + 1}</td>
        <td className="px-2 py-2 font-medium text-gray-800">{item.label}</td>
        <td className="px-2 py-2 text-center">
          <Badge variant="outline" className="text-[10px]">{item.difficulty ?? "—"}</Badge>
        </td>
        <td className="px-2 py-2 text-center">
          {item.passed == null ? (
            <span className="text-xs text-gray-400">—</span>
          ) : item.passed ? (
            <CheckCircle2 className="mx-auto h-4 w-4 text-emerald-500" />
          ) : (
            <XCircle className="mx-auto h-4 w-4 text-red-500" />
          )}
        </td>
        <td className="max-w-56 truncate px-2 py-2 text-xs text-gray-600">{item.gradeDetail ?? "—"}</td>
        <td className="px-2 py-2 text-center tabular-nums text-xs text-gray-600">{fmtMs(item.totalMs)}</td>
      </tr>
      {open && (
        <tr className="border-b border-gray-200 bg-gray-50/60">
          <td colSpan={7} className="px-4 py-4">
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
                <Metric label="首 Token 延迟" value={fmtMs(item.ttftMs)} />
                <Metric label="总耗时" value={fmtMs(item.totalMs)} />
                <Metric label="解码速度" value={fmtTps(item.decodeTps)} />
                <Metric label="输入 Tokens" value={fmtInt(item.promptTokens)} />
                <Metric label="输出 Tokens" value={fmtInt(item.completionTokens)} />
                <Metric label="推理 Tokens" value={fmtInt(item.reasoningTokens)} />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="题目 Prompt">{item.prompt}</Field>
                <Field label="期望答案 / 判定标准">{item.expected}</Field>
              </div>
              <Field label="模型完整回答" mono>{item.answer}</Field>
              {item.reasoning && (
                <Field label={`推理过程（${fmtInt(item.reasoningTokens)} tokens）`}>{item.reasoning}</Field>
              )}
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="判分说明">{item.gradeDetail}</Field>
                {item.error && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-red-500">错误信息</div>
                    <div className="rounded bg-red-50 p-2.5 text-xs text-red-700 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                      {item.error}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * 报告页"题目明细"区：逐题可展开，展示每道题的完整信息——
 * prompt、期望答案、模型完整回答、推理过程、判分依据、性能指标、错误。
 */
export default function ItemDetailTable({
  title,
  items,
}: {
  title: string;
  items: BenchItemDTO[];
}) {
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const [expandAll, setExpandAll] = useState(false);
  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-800">{title}</h3>
        <button
          className="text-xs text-indigo-600 hover:underline"
          onClick={() => setExpandAll(!expandAll)}
        >
          {expandAll ? "全部收起" : "全部展开"}
        </button>
      </div>
      <div className="overflow-x-auto rounded border border-gray-300">
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="bg-gray-100 text-left">
              <th className="w-8 px-2 py-1.5"></th>
              <th className="w-10 px-2 py-1.5 text-center font-bold">#</th>
              <th className="px-2 py-1.5 font-bold">题目</th>
              <th className="w-16 px-2 py-1.5 text-center font-bold">难度</th>
              <th className="w-14 px-2 py-1.5 text-center font-bold">结果</th>
              <th className="px-2 py-1.5 font-bold">判分说明</th>
              <th className="w-20 px-2 py-1.5 text-center font-bold">耗时</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((item, idx) => (
              <Row key={item.id} item={item} index={idx} forceOpen={expandAll} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
