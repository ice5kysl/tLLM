import { useEffect, useState } from "react";
import { Rocket, Loader2, ArrowLeft } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { QUALITY_SUITE, QUALITY_CATEGORIES } from "@contracts/suite";
import { CODE_PROBLEMS, CODE_DIFFICULTIES } from "@contracts/codeSuite";
import { TOOLCALL_SUITE, TOOLCALL_CATEGORIES } from "@contracts/toolcallSuite";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { defaultReportNo } from "@/lib/report";
import { toast } from "sonner";

interface Props {
  onBack: () => void;
  onStarted: (id: number) => void;
}

export default function AssessmentWizard({ onBack, onStarted }: Props) {
  const endpointQuery = trpc.settings.getEndpoint.useQuery();
  const capsQuery = trpc.connection.capabilities.useQuery();

  const [title, setTitle] = useState("");
  const [reportNo, setReportNo] = useState(defaultReportNo());
  const [client, setClient] = useState("");
  const [org, setOrg] = useState("");
  const [tester, setTester] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [environment, setEnvironment] = useState("");

  const [secQuality, setSecQuality] = useState(true);
  const [secCode, setSecCode] = useState(true);
  const [secToolcall, setSecToolcall] = useState(true);
  const [secStability, setSecStability] = useState(true);
  const [secLongctx, setSecLongctx] = useState(false);
  const [secPerf, setSecPerf] = useState(true);
  const [secCapacity, setSecCapacity] = useState(false);

  const [qualityIds, setQualityIds] = useState<Set<string>>(new Set(QUALITY_SUITE.map((c) => c.id)));
  const [codeIds, setCodeIds] = useState<Set<string>>(new Set(CODE_PROBLEMS.map((p) => p.id)));
  const [toolcallIds, setToolcallIds] = useState<Set<string>>(new Set(TOOLCALL_SUITE.map((c) => c.id)));
  const [stabilityPromptsText, setStabilityPromptsText] = useState(
    "用一句话解释什么是量子纠缠。\n请写出一个三位数，要求百位是 3，十位是 5，个位是 7。\n中国的首都是哪里？请直接回答城市名。",
  );
  const [stabilityN, setStabilityN] = useState(5);
  const [longctxLens, setLongctxLens] = useState("4000,16000,32000");
  const [longctxDepths, setLongctxDepths] = useState("10,50,90");
  const [codeSamples, setCodeSamples] = useState(1);
  const [perfRounds, setPerfRounds] = useState(5);
  const [perfStressC, setPerfStressC] = useState(4);
  const [perfStressR, setPerfStressR] = useState(16);
  const [capSteps, setCapSteps] = useState("1,2,4,8");
  const [capReqs, setCapReqs] = useState(8);

  useEffect(() => {
    if (endpointQuery.data && !title) {
      setTitle(`${endpointQuery.data.model} 大模型综合测评报告`);
    }
  }, [endpointQuery.data, title]);

  useEffect(() => {
    if (capsQuery.data && !environment) {
      const c = capsQuery.data;
      setEnvironment(
        `私有化部署 · ${c.serverVersion ?? c.serverType}（OpenAI 兼容接口）` +
          (c.gpuMemoryUtilization ? ` · GPU 显存利用率上限 ${c.gpuMemoryUtilization}%` : "") +
          (c.prefixCaching ? " · 已开启前缀缓存" : ""),
      );
    }
  }, [capsQuery.data, environment]);

  const startMut = trpc.assessments.start.useMutation({
    onSuccess: (d) => {
      toast.success("测评任务已启动");
      onStarted(d.id);
    },
    onError: (e) => toast.error(`启动失败：${e.message}`),
  });

  const toggleSet = (set: Set<string>, id: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setter(next);
  };

  const parsedCapSteps = capSteps.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0);
  const parsedLongctxLens = longctxLens.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0);
  const parsedLongctxDepths = longctxDepths.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0 && n <= 100);
  const stabilityPrompts = stabilityPromptsText.split("\n").map((s) => s.trim()).filter(Boolean);

  const estimate =
    (secQuality ? qualityIds.size : 0) +
    (secCode ? codeIds.size * codeSamples : 0) +
    (secToolcall ? toolcallIds.size : 0) +
    (secStability ? stabilityPrompts.length * stabilityN : 0) +
    (secLongctx ? parsedLongctxLens.length * parsedLongctxDepths.length : 0) +
    (secPerf ? perfRounds + 1 + perfStressR : 0) +
    (secCapacity ? parsedCapSteps.length * capReqs : 0);

  const canStart = title.trim() && estimate > 0 && !startMut.isPending;

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft className="mr-1 h-4 w-4" /> 返回报告列表
      </Button>

      {/* 报告信息 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">一、报告信息</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1 md:col-span-2">
            <Label className="text-xs">报告标题 *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">报告编号</Label>
            <Input value={reportNo} onChange={(e) => setReportNo(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">委托单位（客户）</Label>
            <Input value={client} onChange={(e) => setClient(e.target.value)} placeholder="如：某某科技有限公司" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">测评机构</Label>
            <Input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="如：某某测评中心" />
          </div>
          <div className="space-y-1 md:col-span-1">
            <Label className="text-xs">部署环境</Label>
            <Input value={environment} onChange={(e) => setEnvironment(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">测评人</Label>
            <Input value={tester} onChange={(e) => setTester(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">审核人</Label>
            <Input value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      {/* 测评对象（测评点） */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">二、测评对象与测评点</CardTitle>
          <p className="text-xs text-muted-foreground">勾选本次要执行的测评模块与具体题目/参数，将按顺序自动执行并汇总成报告。</p>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {/* 质量 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <Switch checked={secQuality} onCheckedChange={setSecQuality} /> 通用能力质量测评
              </div>
              <Badge variant="secondary" className="text-xs">{qualityIds.size} 题</Badge>
            </div>
            {secQuality && (
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                {QUALITY_CATEGORIES.map((cat) => {
                  const cases = QUALITY_SUITE.filter((c) => c.category === cat.key);
                  const on = cases.filter((c) => qualityIds.has(c.id)).length;
                  return (
                    <div key={cat.key} className="text-xs">
                      <div className="text-muted-foreground mb-1">{cat.label}（{on}/{cases.length}）</div>
                      {cases.map((c) => (
                        <label key={c.id} className="flex items-center gap-1.5 py-0.5 cursor-pointer text-muted-foreground">
                          <Checkbox className="h-3.5 w-3.5" checked={qualityIds.has(c.id)} onCheckedChange={() => toggleSet(qualityIds, c.id, setQualityIds)} />
                          <span className="truncate">{c.id}</span>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 代码 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <Switch checked={secCode} onCheckedChange={setSecCode} /> 代码生成能力测评
              </div>
              <Badge variant="secondary" className="text-xs">{codeIds.size} 题 × {codeSamples} 采样</Badge>
            </div>
            {secCode && (
              <>
                <div className="mt-3 space-y-1.5">
                  {CODE_DIFFICULTIES.map((diff) => (
                    <div key={diff} className="text-xs">
                      <div className="text-muted-foreground mb-1">{diff}</div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {CODE_PROBLEMS.filter((p) => p.difficulty === diff).map((p) => (
                          <label key={p.id} className="flex items-center gap-1.5 cursor-pointer text-muted-foreground">
                            <Checkbox className="h-3.5 w-3.5" checked={codeIds.has(p.id)} onCheckedChange={() => toggleSet(codeIds, p.id, setCodeIds)} />
                            {p.name}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex items-end gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">每题采样次数</Label>
                    <Input type="number" className="w-20 h-8" min={1} max={5} value={codeSamples} onChange={(e) => setCodeSamples(Number(e.target.value))} />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 工具调用 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <Switch checked={secToolcall} onCheckedChange={setSecToolcall} /> 工具调用能力测评
              </div>
              <Badge variant="secondary" className="text-xs">{toolcallIds.size} 题</Badge>
            </div>
            {secToolcall && (
              <div className="mt-3 space-y-1.5">
                {TOOLCALL_CATEGORIES.map((cat) => (
                  <div key={cat.key} className="text-xs">
                    <div className="text-muted-foreground mb-1">{cat.label}</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {TOOLCALL_SUITE.filter((c) => c.category === cat.key).map((c) => (
                        <label key={c.id} className="flex items-center gap-1.5 cursor-pointer text-muted-foreground">
                          <Checkbox className="h-3.5 w-3.5" checked={toolcallIds.has(c.id)} onCheckedChange={() => toggleSet(toolcallIds, c.id, setToolcallIds)} />
                          {c.id}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 稳定性 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium text-sm">
                <Switch checked={secStability} onCheckedChange={setSecStability} /> 稳定性 / 一致性测评
              </div>
              <Badge variant="secondary" className="text-xs">{stabilityPrompts.length} 条 × {stabilityN} 次</Badge>
            </div>
            {secStability && (
              <div className="mt-3 space-y-2">
                <Label className="text-xs">测试 Prompt（每行一条，temperature=0 重复请求）</Label>
                <textarea
                  className="w-full rounded-md border bg-transparent px-2 py-1.5 text-xs leading-relaxed min-h-20"
                  value={stabilityPromptsText}
                  onChange={(e) => setStabilityPromptsText(e.target.value)}
                />
                <div className="flex items-end gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">重复次数</Label>
                    <Input type="number" className="w-20 h-8" min={2} max={10} value={stabilityN} onChange={(e) => setStabilityN(Number(e.target.value))} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 长上下文 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 font-medium text-sm">
              <Switch checked={secLongctx} onCheckedChange={setSecLongctx} /> 长上下文检索测评（大海捞针）
            </div>
            {secLongctx && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">上下文长度（tokens）</Label>
                  <Input className="w-44 h-8" value={longctxLens} onChange={(e) => setLongctxLens(e.target.value)} placeholder="4000,16000,32000" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">植入深度（%）</Label>
                  <Input className="w-32 h-8" value={longctxDepths} onChange={(e) => setLongctxDepths(e.target.value)} placeholder="10,50,90" />
                </div>
              </div>
            )}
            {secLongctx && (
              <p className="mt-2 text-xs text-muted-foreground">
                注意：长上下文测评耗时较长（每组合需完整生成上下文），64K 长度单题可能需要数分钟。
              </p>
            )}
          </div>

          {/* 性能 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 font-medium text-sm">
              <Switch checked={secPerf} onCheckedChange={setSecPerf} /> 推理性能与效率测评
            </div>
            {secPerf && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">延迟测试轮数</Label>
                  <Input type="number" className="w-20 h-8" min={1} max={50} value={perfRounds} onChange={(e) => setPerfRounds(Number(e.target.value))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">压测并发</Label>
                  <Input type="number" className="w-20 h-8" min={1} max={32} value={perfStressC} onChange={(e) => setPerfStressC(Number(e.target.value))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">压测请求数</Label>
                  <Input type="number" className="w-20 h-8" min={1} max={100} value={perfStressR} onChange={(e) => setPerfStressR(Number(e.target.value))} />
                </div>
              </div>
            )}
          </div>

          {/* 容量 */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center gap-2 font-medium text-sm">
              <Switch checked={secCapacity} onCheckedChange={setSecCapacity} /> 并发容量压测
            </div>
            {secCapacity && (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">并发阶梯</Label>
                  <Input className="w-40 h-8" value={capSteps} onChange={(e) => setCapSteps(e.target.value)} placeholder="1,2,4,8" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">每档请求数</Label>
                  <Input type="number" className="w-20 h-8" min={1} max={100} value={capReqs} onChange={(e) => setCapReqs(Number(e.target.value))} />
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 启动 */}
      <Card>
        <CardContent className="flex items-center justify-between pt-5 pb-4">
          <div className="text-sm text-muted-foreground">
            本次测评共 <span className="font-semibold text-foreground">{estimate}</span> 个执行单元，
            将依次完成能力探测 → 质量 → 代码 → 工具调用 → 稳定性 → 长上下文 → 性能 → 容量 → 汇总结论，
            自动生成正式报告并保存。
          </div>
          <Button
            size="lg"
            disabled={!canStart}
            onClick={() =>
              startMut.mutate({
                title, reportNo, client, org, tester, reviewer, environment,
                sections: {
                  quality: secQuality, code: secCode, perf: secPerf, capacity: secCapacity,
                  toolcall: secToolcall, stability: secStability, longctx: secLongctx,
                },
                qualityCaseIds: Array.from(qualityIds),
                qualityMaxTokens: 4096,
                codeProblemIds: Array.from(codeIds),
                codeSamples,
                codeMaxTokens: 4096,
                toolcallCaseIds: Array.from(toolcallIds),
                stabilityPrompts,
                stabilityN,
                longctxLengths: parsedLongctxLens,
                longctxDepths: parsedLongctxDepths,
                perfLatencyRounds: perfRounds,
                perfMaxTokens: 1024,
                perfIncludePrefill: true,
                perfStressConcurrency: perfStressC,
                perfStressRequests: perfStressR,
                capacitySteps: parsedCapSteps,
                capacityRequestsPerStep: capReqs,
                capacityMaxTokens: 256,
                temperature: 0.6,
              })
            }
          >
            {startMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Rocket className="mr-2 h-4 w-4" />}
            开始完整测评
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
