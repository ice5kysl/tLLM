import { useState } from "react";
import { Download, Trash2, Loader2, Cpu, HardDrive, Thermometer, Zap, Server, Activity, Wifi, WifiOff } from "lucide-react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { trpc } from "@/providers/trpc";
import type { MachineMetricsDTO } from "@contracts/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const COLLECTOR_SCRIPT = `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
GLM 模型测评平台 - 机器资源采集脚本
部署在模型服务器上运行，定时采集 CPU/GPU/内存/温度/功耗并上报到测评平台。

用法：
    python3 collector.py --endpoint http://你的测评平台地址 --interval 3

依赖：仅需标准库；GPU 信息通过 nvidia-smi 读取（无 GPU 时自动跳过）。
"""
import argparse, json, time, subprocess, urllib.request, platform, re
from datetime import datetime, timezone

def read_cpu():
    try:
        with open('/proc/stat') as f:
            parts = f.readline().split()
        vals = list(map(int, parts[1:8]))
        idle = vals[3] + vals[4]
        total = sum(vals)
        time.sleep(0.5)
        with open('/proc/stat') as f:
            parts = f.readline().split()
        vals2 = list(map(int, parts[1:8]))
        idle2 = vals2[3] + vals2[4]
        total2 = sum(vals2)
        dt = total2 - total
        di = idle2 - idle
        return round(100 * (1 - di / dt), 1) if dt > 0 else None
    except Exception:
        return None

def read_mem():
    try:
        info = {}
        with open('/proc/meminfo') as f:
            for line in f:
                k, v = line.split(':')
                info[k.strip()] = int(v.strip().split()[0])  # kB
        total = info.get('MemTotal', 0) // 1024
        avail = info.get('MemAvailable', 0) // 1024
        used = total - avail
        return used, total, round(100 * used / total, 1) if total else None
    except Exception:
        return None, None, None

def read_gpu():
    try:
        out = subprocess.check_output([
            'nvidia-smi',
            '--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw',
            '--format=csv,noheader,nounits'], timeout=5).decode()
        line = out.strip().split('\\n')[0]
        name, util, memu, memt, temp, power = [x.strip() for x in line.split(',')]
        return dict(gpuName=name, gpuUtilPercent=float(util), gpuMemUsedMb=int(float(memu)),
                    gpuMemTotalMb=int(float(memt)), gpuTempC=float(temp), gpuPowerW=float(power))
    except Exception:
        return {}

def send(endpoint, payload):
    url = endpoint.rstrip('/') + '/api/trpc/machine.ingest'
    data = json.dumps({"json": payload}).encode()
    req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'})
    try:
        urllib.request.urlopen(req, timeout=10)
        return True
    except Exception as e:
        print('上报失败:', e)
        return False

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--endpoint', required=True, help='测评平台地址，如 http://192.168.1.10:3000')
    ap.add_argument('--interval', type=float, default=3, help='采集间隔秒数，默认 3')
    args = ap.parse_args()
    print(f'开始采集 -> {args.endpoint}（每 {args.interval}s），Ctrl+C 停止')
    while True:
        used, total, pct = read_mem()
        payload = dict(hostname=platform.node(), cpuPercent=read_cpu(),
                       memUsedMb=used, memTotalMb=total, memPercent=pct,
                       sampledAt=datetime.now(timezone.utc).isoformat())
        payload.update(read_gpu())
        ok = send(args.endpoint, payload)
        print(f"[{datetime.now().strftime('%H:%M:%S')}] CPU {payload['cpuPercent']}% | 内存 {pct}% | GPU {payload.get('gpuUtilPercent','-')}% "
              f"{payload.get('gpuTempC','-')}°C {payload.get('gpuPowerW','-')}W | {'OK' if ok else 'FAIL'}")
        time.sleep(args.interval)

if __name__ == '__main__':
    main()
`;

function LatestCard({ icon: Icon, label, value, sub, color }: {
  icon: React.ElementType; label: string; value: string; sub?: string; color?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 pt-5 pb-4">
        <div className="rounded-lg p-2" style={{ background: `${color ?? "#6366f1"}22` }}>
          <Icon className="h-5 w-5" style={{ color: color ?? "#6366f1" }} />
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="text-lg font-semibold tabular-nums">{value}</div>
          {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
        </div>
      </CardContent>
    </Card>
  );
}

// 采集器最近 90 秒内有数据上报才视为在线
const COLLECTOR_FRESH_MS = 90_000;

export default function ResourceMonitor() {
  const utils = trpc.useUtils();
  const latestQuery = trpc.machine.latest.useQuery(undefined, { refetchInterval: 3000 });
  const vllmQuery = trpc.machine.vllmMetrics.useQuery(undefined, { refetchInterval: 5000 });
  const clearMut = trpc.machine.clear.useMutation({
    onSuccess: () => { toast.success("已清空监控数据"); utils.machine.latest.invalidate(); },
  });
  const [copied, setCopied] = useState(false);

  const rows = (latestQuery.data ?? []) as MachineMetricsDTO[];
  const latest = rows[rows.length - 1];
  const hasGpu = rows.some((r) => r.gpuUtilPercent != null);

  // 采集器在线状态：最新样本时间戳在 90 秒内
  const latestAt = latest
    ? new Date(typeof latest.createdAt === "string" ? latest.createdAt : latest.createdAt).getTime()
    : 0;
  const collectorOnline = latestAt > 0 && Date.now() - latestAt < COLLECTOR_FRESH_MS;

  const vllm = vllmQuery.data;
  const vllmVal = (...names: string[]) => {
    for (const n of names) {
      const v = vllm?.metrics.find((m) => m.name === n)?.value;
      if (v != null) return v;
    }
    return undefined;
  };
  const kvCacheUsage = vllmVal("vllm:kv_cache_usage_perc", "vllm:gpu_cache_usage_perc");

  const chartData = rows.map((r) => {
    const t = typeof r.createdAt === "string" ? new Date(r.createdAt) : r.createdAt;
    return {
      name: t.toLocaleTimeString("zh-CN", { hour12: false }),
      CPU: r.cpuPercent ?? null,
      内存: r.memPercent ?? null,
      GPU利用率: r.gpuUtilPercent ?? null,
      温度: r.gpuTempC ?? null,
      功耗: r.gpuPowerW ?? null,
    };
  });

  const download = () => {
    const blob = new Blob([COLLECTOR_SCRIPT], { type: "text/x-python" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "collector.py";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("采集脚本已下载");
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Server className="h-4 w-4" /> 部署机资源监控
            {collectorOnline ? (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
                <Wifi className="h-3 w-3" /> 采集器在线
              </span>
            ) : (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400">
                <WifiOff className="h-3 w-3" /> 未检测到采集器上报
              </span>
            )}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            本测评平台部署在云端，无法直接读取你模型服务器的硬件。请在运行模型的那台机器上执行下方采集脚本，
            它会每 3 秒采集 CPU / 内存 / GPU 利用率 / 显存 / 温度 / 功耗并上报到这里（建议在压测期间运行，即可得到负载下的资源曲线）。
            {collectorOnline
              ? " 采集器正在上报，下方实时显示硬件资源曲线。"
              : " 如果模型服务器无法访问外网（上报不到本平台），下方会直接展示推理服务 /metrics 接口的服务级指标作为替代。"}
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed">
            <div className="text-muted-foreground"># 1. 下载脚本到你的模型服务器（下载后传输过去，或直接复制内容保存为 collector.py）</div>
            <div className="mt-1.5">python3 collector.py --endpoint <span className="text-indigo-400">http://本测评平台地址</span> --interval 3</div>
          </div>
          <div className="flex gap-2">
            <Button onClick={download}>
              <Download className="mr-2 h-4 w-4" /> 下载采集脚本 collector.py
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(COLLECTOR_SCRIPT);
                setCopied(true);
                toast.success("脚本内容已复制");
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "已复制" : "复制脚本内容"}
            </Button>
            {rows.length > 0 && (
              <Button variant="ghost" className="text-destructive ml-auto" onClick={() => clearMut.mutate()}>
                <Trash2 className="mr-2 h-4 w-4" /> 清空数据
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 采集器离线时：回退展示推理服务 /metrics 服务级指标 */}
      {!collectorOnline && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-indigo-400" /> 推理服务运行指标（来自 vLLM /metrics）
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {vllm?.available
                ? `采集自 ${vllm.url}，每 5 秒刷新。这是推理服务层面的负载指标（不是机器硬件指标），可用于观察服务忙闲与 KV 缓存压力。`
                : vllm
                  ? `无法访问 ${vllm.url}：${vllm.error ?? "未知错误"}。若推理服务未暴露 /metrics 端口，则只能使用采集脚本方案。`
                  : "正在读取推理服务指标…"}
            </p>
          </CardHeader>
          {vllm?.available && (
            <CardContent>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                <LatestCard
                  icon={Activity}
                  label="运行中请求"
                  value={vllmVal("vllm:num_requests_running")?.toString() ?? "—"}
                  sub="正在推理的并发请求"
                  color="#34d399"
                />
                <LatestCard
                  icon={Activity}
                  label="排队中请求"
                  value={vllmVal("vllm:num_requests_waiting")?.toString() ?? "—"}
                  sub="等待调度的请求"
                  color="#f59e0b"
                />
                <LatestCard
                  icon={HardDrive}
                  label="KV 缓存占用"
                  value={kvCacheUsage != null ? `${(kvCacheUsage * 100).toFixed(1)}%` : "—"}
                  sub="GPU KV Cache 水位"
                  color="#f472b6"
                />
                <LatestCard
                  icon={Zap}
                  label="累计输入 Tokens"
                  value={vllmVal("vllm:prompt_tokens_total")?.toLocaleString() ?? "—"}
                  sub="服务启动以来"
                  color="#38bdf8"
                />
                <LatestCard
                  icon={Zap}
                  label="累计生成 Tokens"
                  value={vllmVal("vllm:generation_tokens_total")?.toLocaleString() ?? "—"}
                  sub="服务启动以来"
                  color="#a78bfa"
                />
                <LatestCard
                  icon={Server}
                  label="成功请求数"
                  value={vllmVal("vllm:request_success_total")?.toLocaleString() ?? "—"}
                  sub="服务启动以来"
                  color="#eab308"
                />
              </div>
              {(vllmVal("vllm:avg_generation_throughput_toks_per_s") != null ||
                vllmVal("vllm:avg_prompt_throughput_toks_per_s") != null) && (
                <div className="mt-3 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  实时吞吐：生成 {vllmVal("vllm:avg_generation_throughput_toks_per_s")?.toFixed(1) ?? "—"} tok/s
                  · 输入 {vllmVal("vllm:avg_prompt_throughput_toks_per_s")?.toFixed(1) ?? "—"} tok/s
                  {vllmVal("vllm:num_preemptions_total") != null && vllmVal("vllm:num_preemptions_total")! > 0 && (
                    <span className="text-amber-400">
                      {" "}· 发生 {vllmVal("vllm:num_preemptions_total")} 次 KV 抢占（说明显存压力较大）
                    </span>
                  )}
                </div>
              )}
            </CardContent>
          )}
        </Card>
      )}

      {rows.length === 0 ? (
        // 采集器无数据：若 vLLM 指标也不可用才提示（可用时上面已展示服务级指标）
        vllm && !vllm.available ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              暂无硬件监控数据 —— 推理服务 /metrics 也不可达。如需 CPU/GPU/温度/功耗曲线，
              请将采集脚本传输到模型服务器上运行（支持纯内网：脚本只向本平台上报）。
            </CardContent>
          </Card>
        ) : latestQuery.isLoading && !vllm ? (
          <Card>
            <CardContent className="flex justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </CardContent>
          </Card>
        ) : null
      ) : (
        <>
          {latest && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              <LatestCard icon={Cpu} label="CPU 利用率" value={latest.cpuPercent != null ? `${latest.cpuPercent}%` : "—"} sub={latest.hostname ?? ""} color="#38bdf8" />
              <LatestCard icon={HardDrive} label="内存" value={latest.memPercent != null ? `${latest.memPercent}%` : "—"} sub={latest.memTotalMb ? `${Math.round((latest.memUsedMb ?? 0) / 1024)} / ${Math.round(latest.memTotalMb / 1024)} GB` : ""} color="#a78bfa" />
              {hasGpu && (
                <>
                  <LatestCard icon={Server} label="GPU 利用率" value={latest.gpuUtilPercent != null ? `${latest.gpuUtilPercent}%` : "—"} sub={latest.gpuName ?? ""} color="#34d399" />
                  <LatestCard icon={HardDrive} label="显存" value={latest.gpuMemTotalMb ? `${Math.round((latest.gpuMemUsedMb ?? 0) / 1024)} / ${Math.round(latest.gpuMemTotalMb / 1024)} GB` : "—"} sub="GPU Memory" color="#f472b6" />
                  <LatestCard icon={Thermometer} label="GPU 温度" value={latest.gpuTempC != null ? `${latest.gpuTempC}°C` : "—"} color={(latest.gpuTempC ?? 0) > 80 ? "#ef4444" : "#f59e0b"} />
                  <LatestCard icon={Zap} label="GPU 功耗" value={latest.gpuPowerW != null ? `${Math.round(latest.gpuPowerW)} W` : "—"} color="#eab308" />
                </>
              )}
            </div>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">利用率曲线（%）</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="CPU" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="内存" stroke="#a78bfa" fill="#a78bfa" fillOpacity={0.2} />
                    {hasGpu && <Area type="monotone" dataKey="GPU利用率" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {hasGpu && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">GPU 温度（°C）</CardTitle></CardHeader>
                <CardContent>
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", fontSize: 12 }} />
                        <Area type="monotone" dataKey="温度" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.25} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">GPU 功耗（W）</CardTitle></CardHeader>
                <CardContent>
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", fontSize: 12 }} />
                        <Area type="monotone" dataKey="功耗" stroke="#eab308" fill="#eab308" fillOpacity={0.25} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}
