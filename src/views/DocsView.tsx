import { Download, Server, Database, Globe, Settings2, Activity, HelpCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

function Code({ children }: { children: string }) {
  return (
    <pre className="mt-2 overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
      {children}
    </pre>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-xs font-bold text-indigo-400">
          {n}
        </span>
        {title}
      </div>
      <div className="mt-2 text-xs leading-relaxed text-muted-foreground">{children}</div>
    </div>
  );
}

const SQL_TABLES = `CREATE DATABASE glm_bench CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE settings (
  \`key\` varchar(128) PRIMARY KEY,
  \`value\` json NOT NULL,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE bench_runs (
  id bigint unsigned AUTO_INCREMENT PRIMARY KEY,
  type enum('quality','perf','code','capacity','longctx','stability','toolcall','modelcompare') NOT NULL,
  name varchar(255) NOT NULL,
  status enum('pending','running','completed','failed','stopped') NOT NULL DEFAULT 'pending',
  progress int NOT NULL DEFAULT 0,
  total int NOT NULL DEFAULT 0,
  config json NOT NULL,
  summary json,
  error text,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  finished_at timestamp NULL
);

CREATE TABLE bench_items (
  id bigint unsigned AUTO_INCREMENT PRIMARY KEY,
  run_id bigint unsigned NOT NULL,
  kind varchar(64) NOT NULL,
  label varchar(255) NOT NULL,
  difficulty varchar(32),
  prompt text,
  expected text,
  answer text,
  reasoning text,
  passed boolean,
  grade_detail varchar(512),
  ttft_ms float,
  total_ms float,
  prompt_tokens int,
  completion_tokens int,
  reasoning_tokens int,
  decode_tps float,
  error text,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT bench_items_run_id_fk FOREIGN KEY (run_id) REFERENCES bench_runs(id) ON DELETE CASCADE
);

CREATE TABLE machine_metrics (
  id bigint unsigned AUTO_INCREMENT PRIMARY KEY,
  hostname varchar(255),
  cpu_percent float,
  mem_used_mb int,
  mem_total_mb int,
  mem_percent float,
  gpu_name varchar(255),
  gpu_util_percent float,
  gpu_mem_used_mb int,
  gpu_mem_total_mb int,
  gpu_temp_c float,
  gpu_power_w float,
  sampled_at timestamp NULL,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE reports (
  id bigint unsigned AUTO_INCREMENT PRIMARY KEY,
  title varchar(255) NOT NULL,
  report_no varchar(64) NOT NULL,
  client varchar(255),
  org varchar(255),
  tester varchar(128),
  reviewer varchar(128),
  environment varchar(512),
  status enum('pending','running','completed','failed','stopped') NOT NULL DEFAULT 'pending',
  progress int NOT NULL DEFAULT 0,
  total int NOT NULL DEFAULT 0,
  current_stage varchar(255),
  config json NOT NULL,
  quality_run_id bigint unsigned,
  code_run_id bigint unsigned,
  perf_run_id bigint unsigned,
  capacity_run_id bigint unsigned,
  longctx_run_id bigint unsigned,
  toolcall_run_id bigint unsigned,
  stability_run_id bigint unsigned,
  conclusion json,
  capabilities json,
  error text,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  finished_at timestamp NULL
);`;

export default function DocsView() {
  const download = () => {
    const a = document.createElement("a");
    a.href = "/docs/私有网络部署指南.md";
    a.download = "私有网络部署指南.md";
    a.click();
    toast.success("部署指南已下载");
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5 pb-4">
          <div className="text-xs leading-relaxed text-muted-foreground">
            <span className="text-sm font-medium text-foreground">私有网络部署与使用指南</span>
            <br />
            将本平台部署在企业内网，测评内网中私有化部署的大模型。运行全程无需访问互联网。
          </div>
          <Button onClick={download}>
            <Download className="mr-2 h-4 w-4" /> 下载完整指南（Markdown）
          </Button>
        </CardContent>
      </Card>

      {/* 架构 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Server className="h-4 w-4 text-indigo-400" /> 1. 架构与部署前提
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
          <p>
            架构：<span className="text-foreground">React 前端 + Hono/tRPC 后端（Node.js 单进程）+ MySQL 数据库</span>。
            被测对象只需提供 OpenAI 兼容接口（<code className="text-foreground">/v1/chat/completions</code>），
            vLLM / SGLang / TGI / Xinference 等推理框架均可。
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <tbody>
                {[
                  ["操作系统", "Linux（推荐）/ macOS"],
                  ["Node.js", "≥ 20"],
                  ["数据库", "MySQL 8.0+ 或兼容 MySQL 协议的 TiDB"],
                  ["内存", "≥ 2 GB"],
                  ["网络", "测评平台 → LLM 端点可达；浏览器 → 测评平台可达；无需访问互联网"],
                ].map(([k, v]) => (
                  <tr key={k} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium text-foreground w-28">{k}</td>
                    <td className="px-3 py-2">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            本项目未启用登录认证，内网信任环境下部署后即开即用；测评数据（历史记录、报告）全平台共享。
          </p>
        </CardContent>
      </Card>

      {/* 部署步骤 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4 text-indigo-400" /> 2. 部署步骤
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Step n="1" title="获取代码">
            从 Kimi 平台版本卡「导出代码」下载 zip 解压到部署服务器，或通过 git 获取副本。
            导出的代码不含云端数据库配置，需按下文配置自有数据库。
          </Step>
          <Step n="2" title="准备数据库（建库 + 5 张表）">
            在 MySQL 中执行以下 SQL（也可下载完整 Markdown 指南复制）：
            <Code>{SQL_TABLES}</Code>
          </Step>
          <Step n="3" title="配置环境变量 .env（项目根目录）">
            <Code>{`# 必填：指向你的 MySQL
DATABASE_URL=mysql://用户名:密码@127.0.0.1:3306/glm_bench

# 以下三项为平台登录预留（未启用），填任意占位值即可
APP_ID=local
APP_SECRET=local
VITE_APP_ID=local`}</Code>
          </Step>
          <Step n="4" title="安装依赖、构建、启动">
            <Code>{`npm install        # 无外网：npm install --registry=http://内网npm镜像
npm run build      # 构建前端 + 打包后端到 dist/
npm start          # 生产模式启动，默认端口 3000`}</Code>
            <p className="mt-2">
              无外网依赖安装三选一：① 内网 Nexus/Verdaccio npm 镜像（推荐）；
              ② 有网机器同环境 npm install 后打包 node_modules 拷贝；
              ③ verdaccio 缓存离线导出。生产常驻建议用 systemd 或 pm2。
            </p>
          </Step>
          <Step n="5" title="验证">
            浏览器打开 <code className="text-foreground">http://服务器IP:3000</code>，进入「连接配置」页配置被测模型。
          </Step>
        </CardContent>
      </Card>

      {/* 配置模型 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Settings2 className="h-4 w-4 text-indigo-400" /> 3. 配置被测模型
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground">
          在「连接配置」页填写：<span className="text-foreground">Base URL</span>（
          <code className="text-foreground">http://&lt;LLM服务器&gt;:&lt;端口&gt;/v1</code>，注意带 /v1）、
          <span className="text-foreground">API Key</span>（vLLM 无鉴权可填任意值）、
          <span className="text-foreground">模型名</span>（与 /v1/models 返回的 ID 一致）。
          然后点「测试连接」与「探测能力画像」，自动获取推理服务版本、最大上下文、thinking、tool calling、KV 缓存容量等信息。
        </CardContent>
      </Card>

      {/* 资源监控 */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4 text-indigo-400" /> 4. 机器资源监控（纯内网）
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <p>
            <span className="text-foreground">方式一 · collector.py 采集脚本（推荐）</span>：
            在「资源监控」页下载脚本传到模型服务器运行
            <code className="text-foreground">python3 collector.py --endpoint http://&lt;测评平台IP&gt;:3000 --interval 3</code>。
            脚本仅依赖 Python 标准库（GPU 读 nvidia-smi），只向测评平台单向上报，模型服务器无需访问互联网。
          </p>
          <p>
            <span className="text-foreground">方式二 · vLLM /metrics 回退</span>：
            若模型服务器完全隔离无法上报，资源监控页自动回退展示推理服务 /metrics 的服务级指标
            （运行中/排队请求、KV 缓存水位、累计 tokens 等）。
          </p>
        </CardContent>
      </Card>

      {/* 无外网 + FAQ */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe className="h-4 w-4 text-indigo-400" /> 5. 无外网注意事项
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground">
          平台运行时不调用任何互联网服务：无登录、无外部 API、无 CDN 资源、无在线字体（系统字体栈）。
          报告导出（PDF 打印 / Word / Markdown）全部在本地完成，测评数据不出内网。
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <HelpCircle className="h-4 w-4 text-indigo-400" /> 6. 常见问题
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
          {[
            ["页面打不开", "检查端口 3000 占用（lsof -ti:3000）与防火墙/安全组放行。"],
            ["报 Missing required environment variable: DATABASE_URL", ".env 未创建或未在项目根目录，或 DATABASE_URL 为空。"],
            ["连接测试失败", "确认测评平台服务器能 curl 通 http://<LLM>/v1/models；模型名与 /v1/models 返回的 ID 完全一致；API Key 正确。"],
            ["报告中心任务一直显示“测评中”", "服务重启遗留的僵尸任务基于心跳（5 分钟无更新）自动标记失败；也可直接点「停止测评」。"],
            ["代码测评的 Python 在哪里执行", "在测评平台服务器本地临时隔离目录执行（需有 python3），不在被测模型服务器上执行。"],
          ].map(([q, a]) => (
            <div key={q} className="rounded-lg border p-3">
              <div className="font-medium text-foreground">Q：{q}</div>
              <div className="mt-1">{a}</div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
