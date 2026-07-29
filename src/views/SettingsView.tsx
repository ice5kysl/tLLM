import { useEffect, useState } from "react";
import { PlugZap, Save, Loader2, CheckCircle2, XCircle, ScanSearch, RefreshCw } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type { ConnectionTestResult, ModelCapabilities } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

function CapRow({ label, ok, text }: { label: string; ok: boolean; text?: string }) {
  return (
    <div className="flex items-center justify-between rounded border px-3 py-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-center gap-2">
        {text && <span className="text-xs tabular-nums">{text}</span>}
        {ok ? (
          <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-xs">支持</Badge>
        ) : (
          <Badge variant="outline" className="text-xs text-muted-foreground">不支持</Badge>
        )}
      </div>
    </div>
  );
}

export default function SettingsView() {
  const endpointQuery = trpc.settings.getEndpoint.useQuery();
  const capsQuery = trpc.connection.capabilities.useQuery();
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [caps, setCaps] = useState<ModelCapabilities | null>(null);

  useEffect(() => {
    if (endpointQuery.data) {
      setBaseUrl(endpointQuery.data.baseUrl);
      setApiKey(endpointQuery.data.apiKey);
      setModel(endpointQuery.data.model);
    }
  }, [endpointQuery.data]);

  useEffect(() => {
    if (capsQuery.data) setCaps(capsQuery.data);
  }, [capsQuery.data]);

  const utils = trpc.useUtils();
  const saveMut = trpc.settings.setEndpoint.useMutation({
    onSuccess: () => toast.success("端点配置已保存"),
    onError: (e) => toast.error(e.message),
  });
  const testMut = trpc.connection.test.useMutation({
    onSuccess: (d) => {
      setTestResult(d);
      if (d.ok) toast.success(`连接成功，延迟 ${d.latencyMs}ms`);
      else toast.error("连接失败");
    },
    onError: (e) => toast.error(e.message),
  });
  const probeMut = trpc.connection.probe.useMutation({
    onSuccess: (d) => {
      setCaps(d);
      toast.success("能力画像探测完成");
      utils.connection.capabilities.invalidate();
    },
    onError: (e) => toast.error(`探测失败：${e.message}`),
  });

  return (
    <div className="max-w-2xl space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">模型服务端点</CardTitle>
          <p className="text-xs text-muted-foreground">
            配置 OpenAI 兼容接口地址（/v1）。所有测评请求均由服务端代理转发，配置保存在云端数据库。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Base URL</Label>
            <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="http://your-server:port/v1" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">API Key</Label>
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-..." />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">模型名称</Label>
            <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="glm-5.2" />
          </div>
          <div className="flex gap-2 pt-1">
            <Button onClick={() => saveMut.mutate({ baseUrl, apiKey, model })} disabled={saveMut.isPending || !baseUrl || !apiKey || !model}>
              {saveMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              保存配置
            </Button>
            <Button
              variant="outline"
              onClick={() => { setTestResult(null); testMut.mutate({ endpoint: { baseUrl, apiKey, model } }); }}
              disabled={testMut.isPending || !baseUrl || !apiKey}
            >
              {testMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <PlugZap className="mr-2 h-4 w-4" />}
              测试连接
            </Button>
          </div>
        </CardContent>
      </Card>

      {testResult && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              {testResult.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-red-500" />}
              连接测试结果
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">接口延迟</span><span className="tabular-nums">{testResult.latencyMs} ms</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">可用模型</span><span>{testResult.models.join(", ") || "—"}</span></div>
            {testResult.maxModelLen && (
              <div className="flex justify-between"><span className="text-muted-foreground">最大上下文长度</span><span className="tabular-nums">{testResult.maxModelLen.toLocaleString()} tokens</span></div>
            )}
            {testResult.error && (
              <div className="rounded bg-destructive/10 p-2 text-xs text-destructive whitespace-pre-wrap">{testResult.error}</div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 能力画像 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">模型能力画像</CardTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={() => probeMut.mutate({ endpoint: { baseUrl, apiKey, model } })}
              disabled={probeMut.isPending || !baseUrl || !apiKey || !model}
            >
              {probeMut.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ScanSearch className="mr-2 h-4 w-4" />}
              {caps ? "重新探测" : "自动探测能力"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            通过真实请求探测部署的能力：思考链、工具调用、流式、上下文、缓存配置等。结果用于报告自动填充。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {!caps ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              尚未探测，点击右上角「自动探测能力」
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded border px-3 py-2">
                  <div className="text-muted-foreground">模型标识</div>
                  <div className="mt-0.5 font-medium">{caps.modelId}</div>
                </div>
                <div className="rounded border px-3 py-2">
                  <div className="text-muted-foreground">推理服务</div>
                  <div className="mt-0.5 font-medium">{caps.serverVersion ?? caps.serverType}</div>
                </div>
                <div className="rounded border px-3 py-2">
                  <div className="text-muted-foreground">最大上下文</div>
                  <div className="mt-0.5 font-medium tabular-nums">
                    {caps.maxModelLen ? `${caps.maxModelLen.toLocaleString()} tokens` : "未知"}
                  </div>
                </div>
                <div className="rounded border px-3 py-2">
                  <div className="text-muted-foreground">量化信息</div>
                  <div className="mt-0.5 font-medium">{caps.quantization}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <CapRow label="思考链（Thinking）" ok={caps.supportsThinking} text={caps.supportsThinking ? (caps.thinkingToggleable ? "可控开关" : "始终开启") : undefined} />
                <CapRow label="工具调用（Tool Call）" ok={caps.supportsToolCall} />
                <CapRow label="流式输出（Streaming）" ok={caps.supportsStreaming} />
                <CapRow label="前缀缓存（Prefix Caching）" ok={!!caps.prefixCaching} text={caps.prefixCaching === null ? "未知" : caps.prefixCaching ? "已开启" : "未开启"} />
              </div>

              {caps.kvCacheTokens && (
                <div className="rounded border border-indigo-500/30 bg-indigo-500/5 px-3 py-2 text-xs">
                  <div className="font-medium text-indigo-300">并发容量参考（KV 缓存）</div>
                  <div className="mt-1 text-muted-foreground leading-relaxed">
                    GPU KV 缓存共 <span className="tabular-nums text-foreground">{caps.kvCacheBlocks?.toLocaleString()}</span> 块 / 约{" "}
                    <span className="tabular-nums text-foreground">{caps.kvCacheTokens.toLocaleString()}</span> tokens，
                    GPU 显存利用率上限 <span className="tabular-nums text-foreground">{caps.gpuMemoryUtilization}%</span>。
                    单请求按输入+输出约 1k tokens 估算，理论上可同时驻留约{" "}
                    <span className="tabular-nums text-foreground">~{Math.floor(caps.kvCacheTokens / 1000)}</span> 个请求；
                    实际并发能力以「容量压测」实测吞吐拐点为准。
                  </div>
                </div>
              )}

              {caps.notes.length > 0 && (
                <div className="space-y-1">
                  {caps.notes.map((n, i) => (
                    <div key={i} className="text-[11px] text-amber-400/80">· {n}</div>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <RefreshCw className="h-3 w-3" /> 探测时间：{new Date(caps.probedAt).toLocaleString("zh-CN", { hour12: false })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
