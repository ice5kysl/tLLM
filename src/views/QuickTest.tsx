import { useState } from "react";
import { Send, Loader2 } from "lucide-react";
import { trpc } from "@/providers/trpc";
import type { ChatMetrics } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtInt, fmtMs, fmtTps } from "@/lib/format";
import { toast } from "sonner";

export default function QuickTest() {
  const [message, setMessage] = useState("");
  const [system, setSystem] = useState("");
  const [maxTokens, setMaxTokens] = useState(4096);
  const [temperature, setTemperature] = useState(0.6);
  const [result, setResult] = useState<ChatMetrics | null>(null);

  const sendMut = trpc.chat.send.useMutation({
    onSuccess: (d) => setResult(d),
    onError: (e) => toast.error(`请求失败：${e.message}`),
  });

  const send = () => {
    if (!message.trim()) return;
    setResult(null);
    sendMut.mutate({ message, system: system || undefined, maxTokens, temperature });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">快速单条测试</CardTitle>
          <p className="text-xs text-muted-foreground">
            发送任意 prompt，实时测量首 Token 延迟、响应时间、解码速度与 token 用量。
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">System Prompt（可选）</Label>
            <Input
              placeholder="例如：你是一个乐于助人的助手"
              value={system}
              onChange={(e) => setSystem(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">用户输入</Label>
            <Textarea
              rows={6}
              placeholder="输入要测试的 prompt…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
              }}
            />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label className="text-xs">max_tokens</Label>
              <Input
                type="number"
                className="w-28"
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
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
              />
            </div>
            <Button onClick={send} disabled={sendMut.isPending || !message.trim()}>
              {sendMut.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              发送（Ctrl+Enter）
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {sendMut.isPending && (
          <Card>
            <CardContent className="flex items-center gap-2 py-8 justify-center text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> 等待模型响应…
            </CardContent>
          </Card>
        )}
        {result && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {[
                { label: "首 Token 延迟", value: fmtMs(result.ttftMs) },
                { label: "总响应时间", value: fmtMs(result.totalMs) },
                { label: "解码速度", value: fmtTps(result.decodeTps) },
                { label: "输入 Tokens", value: fmtInt(result.promptTokens) },
                { label: "输出 Tokens", value: fmtInt(result.completionTokens) },
                {
                  label: "推理 Tokens",
                  value: result.reasoningTokens != null ? fmtInt(result.reasoningTokens) : "—",
                },
              ].map((s) => (
                <Card key={s.label}>
                  <CardContent className="pt-4 pb-3">
                    <div className="text-xs text-muted-foreground">{s.label}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{s.value}</div>
                  </CardContent>
                </Card>
              ))}
            </div>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  模型回答
                  {result.finishReason && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      finish_reason: {result.finishReason}
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded bg-muted p-3 text-sm whitespace-pre-wrap break-words max-h-96 overflow-y-auto">
                  {result.content || (
                    <span className="text-muted-foreground">
                      （无最终回答内容——可能是 max_tokens 过小，推理过程尚未完成）
                    </span>
                  )}
                </div>
                {result.reasoning && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">
                      查看推理过程（reasoning）
                    </summary>
                    <div className="mt-2 rounded bg-muted/50 p-3 whitespace-pre-wrap break-words max-h-64 overflow-y-auto text-muted-foreground">
                      {result.reasoning}
                    </div>
                  </details>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
