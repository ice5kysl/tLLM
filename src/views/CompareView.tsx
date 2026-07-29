import { useMemo, useState } from "react";
import { GitCompareArrows, TrendingUp, TrendingDown, Minus, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import {
  RUN_TYPE_LABEL,
  type BenchRunDTO,
  type CompareMetric,
  type QualitySummary,
} from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { fmtTime } from "@/lib/format";

function Delta({ m }: { m: CompareMetric }) {
  if (m.a === null || m.b === null) return <span className="text-muted-foreground text-xs">—</span>;
  const diff = m.b - m.a;
  if (Math.abs(diff) < 1e-9) return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Minus className="h-3 w-3" /> 持平</span>;
  const improved = m.higherIsBetter ? diff > 0 : diff < 0;
  const pct = m.a !== 0 ? Math.abs((diff / m.a) * 100) : 0;
  return (
    <span className={`flex items-center gap-1 text-xs font-medium ${improved ? "text-emerald-400" : "text-red-400"}`}>
      {improved ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
      {diff > 0 ? "+" : ""}{Number.isInteger(diff) ? diff : diff.toFixed(1)}{m.unit === "%" || m.unit === "分" || m.unit === "人" ? m.unit : ""}
      {pct > 0.5 && <span className="text-muted-foreground">({pct.toFixed(0)}%)</span>}
    </span>
  );
}

function RunSelect({ label, runs, value, onChange, exclude }: {
  label: string; runs: BenchRunDTO[]; value: number | null; onChange: (v: number) => void; exclude: number | null;
}) {
  const options = runs.filter((r) => r.status === "completed" && r.id !== exclude);
  return (
    <div className="space-y-1.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <Select value={value === null ? undefined : String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger><SelectValue placeholder="选择一次已完成测评" /></SelectTrigger>
        <SelectContent>
          {options.map((r) => (
            <SelectItem key={r.id} value={String(r.id)}>
              #{r.id} · {fmtTime(r.createdAt)}
              {r.type === "quality" && r.summary ? `（${(r.summary as QualitySummary).score}分）` : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export default function CompareView() {
  const runsQuery = trpc.runs.list.useQuery();
  const runs = (runsQuery.data ?? []) as BenchRunDTO[];
  const [type, setType] = useState<string>("quality");
  const [runA, setRunA] = useState<number | null>(null);
  const [runB, setRunB] = useState<number | null>(null);

  const typeRuns = useMemo(() => runs.filter((r) => r.type === type), [runs, type]);

  const compareQuery = trpc.runs.compare.useQuery(
    { runA: runA!, runB: runB! },
    { enabled: runA !== null && runB !== null },
  );
  const result = compareQuery.data;

  const types = [...new Set(runs.filter((r) => r.status === "completed").map((r) => r.type))];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <GitCompareArrows className="h-4 w-4" /> 历史对比 / 回归测试
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            选择同类型的两次已完成测评并排对比——适合验证模型升级、参数调整、部署变更前后的差异（例如“升级后到底好了多少”）。
          </p>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">测评类型</div>
            <Select value={type} onValueChange={(v) => { setType(v); setRunA(null); setRunB(null); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t} value={t}>{RUN_TYPE_LABEL[t as keyof typeof RUN_TYPE_LABEL]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <RunSelect label="基线 A（旧）" runs={typeRuns} value={runA} onChange={setRunA} exclude={runB} />
          <RunSelect label="对比 B（新）" runs={typeRuns} value={runB} onChange={setRunB} exclude={runA} />
        </CardContent>
      </Card>

      {runA !== null && runB !== null && (
        compareQuery.isLoading ? (
          <Card><CardContent className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></CardContent></Card>
        ) : result ? (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">关键指标对比</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>指标</TableHead>
                      <TableHead className="text-right">基线 A #{result.runA.id}</TableHead>
                      <TableHead className="text-right">对比 B #{result.runB.id}</TableHead>
                      <TableHead className="text-right">变化（B 相对 A）</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.metrics.map((m) => (
                      <TableRow key={m.label}>
                        <TableCell className="text-sm">{m.label}</TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {m.a !== null ? `${m.a}${m.unit === "%" || m.unit === "分" || m.unit === "人" ? m.unit : ` ${m.unit}`}` : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-medium">
                          {m.b !== null ? `${m.b}${m.unit === "%" || m.unit === "分" || m.unit === "人" ? m.unit : ` ${m.unit}`}` : "—"}
                        </TableCell>
                        <TableCell className="text-right"><Delta m={m} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {result.qualityDetail && (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">分维度得分对比</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {result.qualityDetail.map((d) => {
                    const diff = d.b - d.a;
                    return (
                      <div key={d.category} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span>{d.category}</span>
                          <span className={`tabular-nums font-medium ${diff > 0 ? "text-emerald-400" : diff < 0 ? "text-red-400" : "text-muted-foreground"}`}>
                            {d.a} → {d.b}（{diff > 0 ? "+" : ""}{diff}）
                          </span>
                        </div>
                        <div className="relative h-2 rounded-full bg-muted">
                          <div className="absolute h-2 rounded-full bg-muted-foreground/40" style={{ width: `${d.a}%` }} />
                          <div className={`absolute h-2 rounded-full ${d.b >= d.a ? "bg-emerald-500/70" : "bg-red-500/70"}`} style={{ width: `${d.b}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex gap-4 pt-1 text-[10px] text-muted-foreground">
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-muted-foreground/40" /> 基线 A</span>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500/70" /> 对比 B</span>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        ) : (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">无法对比（数据不存在）</CardContent></Card>
        )
      )}

      {(runA === null || runB === null) && (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            选择基线 A 和对比 B 两次测评后，这里会展示并排差异
          </CardContent>
        </Card>
      )}
    </div>
  );
}
