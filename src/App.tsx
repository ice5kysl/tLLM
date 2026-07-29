import { useEffect } from "react";
import { Routes, Route, useLocation, useNavigate, useParams, Navigate } from "react-router";
import {
  LayoutDashboard,
  Award,
  Gauge,
  Code2,
  MessageSquareText,
  History,
  FileText,
  Settings,
  BrainCircuit,
  Network,
  ActivitySquare,
  TextSearch,
  GitCompareArrows,
  Repeat2,
  Wrench,
  BarChart3,
  BookOpen,
} from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import Dashboard from "@/views/Dashboard";
import QualityBench from "@/views/QualityBench";
import PerfBench from "@/views/PerfBench";
import CodeBench from "@/views/CodeBench";
import QuickTest from "@/views/QuickTest";
import HistoryView from "@/views/History";
import ReportCenter from "@/views/ReportCenter";
import CapacityBench from "@/views/CapacityBench";
import ResourceMonitor from "@/views/ResourceMonitor";
import LongCtxBench from "@/views/LongCtxBench";
import CompareView from "@/views/CompareView";
import SettingsView from "@/views/SettingsView";
import StabilityBench from "@/views/StabilityBench";
import ToolCallBench from "@/views/ToolCallBench";
import ModelCompare from "@/views/ModelCompare";
import AssessmentWizard from "@/views/AssessmentWizard";
import ReportDetail from "@/views/ReportDetail";
import DocsView from "@/views/DocsView";

const NAV_GROUPS: { group: string; items: { key: string; path: string; label: string; icon: React.ElementType }[] }[] = [
  {
    group: "概览",
    items: [{ key: "dashboard", path: "/", label: "总览", icon: LayoutDashboard }],
  },
  {
    group: "能力测评",
    items: [
      { key: "quality", path: "/quality", label: "质量测评", icon: Award },
      { key: "code", path: "/code", label: "代码测评", icon: Code2 },
      { key: "longctx", path: "/longctx", label: "长上下文", icon: TextSearch },
      { key: "toolcall", path: "/toolcall", label: "工具调用", icon: Wrench },
      { key: "stability", path: "/stability", label: "稳定性", icon: Repeat2 },
      { key: "quick", path: "/quick", label: "快速测试", icon: MessageSquareText },
    ],
  },
  {
    group: "性能与容量",
    items: [
      { key: "perf", path: "/perf", label: "性能压测", icon: Gauge },
      { key: "capacity", path: "/capacity", label: "容量压测", icon: Network },
    ],
  },
  {
    group: "监控与记录",
    items: [
      { key: "resource", path: "/resource", label: "资源监控", icon: ActivitySquare },
      { key: "history", path: "/history", label: "历史报告", icon: History },
      { key: "compare", path: "/compare", label: "历史对比", icon: GitCompareArrows },
    ],
  },
  {
    group: "交付与管理",
    items: [
      { key: "report", path: "/report", label: "报告中心", icon: FileText },
      { key: "modelcompare", path: "/modelcompare", label: "多模型对比", icon: BarChart3 },
      { key: "docs", path: "/docs", label: "部署文档", icon: BookOpen },
      { key: "settings", path: "/settings", label: "连接配置", icon: Settings },
    ],
  },
];

const TITLES: Record<string, { title: string; desc: string }> = {
  "/": { title: "总览", desc: "模型服务状态与测评概览" },
  "/quality": { title: "质量测评", desc: "多维度基准题自动判分" },
  "/code": { title: "代码测评", desc: "真实执行代码验证正确性 · pass@1 / pass@k" },
  "/longctx": { title: "长上下文测评", desc: "大海捞针：验证标称上下文与实际可用上下文的差距" },
  "/compare": { title: "历史对比", desc: "两次测评并排对比，验证升级/变更效果" },
  "/perf": { title: "性能压测", desc: "延迟、吞吐、并发效率全维度测量" },
  "/capacity": { title: "容量压测", desc: "并发阶梯加压，定位可支撑的最大同时使用人数" },
  "/resource": { title: "资源监控", desc: "部署机 CPU / GPU / 内存 / 温度 / 功耗曲线" },
  "/quick": { title: "快速测试", desc: "单条请求实时指标" },
  "/history": { title: "历史报告", desc: "历次测评记录与对比" },
  "/report": { title: "报告中心", desc: "生成面向客户的正式测评报告" },
  "/toolcall": { title: "工具调用测评", desc: "多工具、嵌套参数场景的调用正确率验证" },
  "/stability": { title: "稳定性 / 一致性测评", desc: "同一 Prompt 重复 N 次，统计输出一致率，反映部署确定性" },
  "/modelcompare": { title: "多模型对比", desc: "多个部署端点横向跑同一题库，生成对比矩阵" },
  "/docs": { title: "部署文档", desc: "私有网络环境下的部署与使用指南" },
  "/settings": { title: "连接配置", desc: "模型服务端点管理" },
};

function titleOf(pathname: string) {
  if (TITLES[pathname]) return TITLES[pathname];
  // /report/new、/report/:id 等子路径归入报告中心
  const first = "/" + (pathname.split("/")[1] ?? "");
  return TITLES[first] ?? { title: "GLM 模型测评平台", desc: "" };
}

function ReportDetailRoute() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const numId = Number(id);
  if (!Number.isFinite(numId)) return <Navigate to="/report" replace />;
  return <ReportDetail id={numId} onBack={() => navigate("/report")} />;
}

function AssessmentWizardRoute() {
  const navigate = useNavigate();
  return (
    <AssessmentWizard
      onBack={() => navigate("/report")}
      onStarted={(id) => navigate(`/report/${id}`)}
    />
  );
}

/** 隐藏发布平台注入的右下角「Kimi Agent」标识 */
function useHideKimiBadge() {
  useEffect(() => {
    const hide = () => {
      document
        .querySelectorAll('a[href="https://www.kimi.com/agent"]')
        .forEach((a) => {
          // 向上找到最外层 fixed/absolute 容器整体隐藏，只隐藏链接本身可能残留背景
          let el: HTMLElement | null = a as HTMLElement;
          let top: HTMLElement = a as HTMLElement;
          while (el && el !== document.body) {
            const pos = window.getComputedStyle(el).position;
            if (pos === "fixed" || pos === "absolute") top = el;
            el = el.parentElement;
          }
          top.style.display = "none";
        });
    };
    hide();
    const observer = new MutationObserver(hide);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const meta = titleOf(location.pathname);
  useHideKimiBadge();

  const isActive = (path: string) =>
    path === "/" ? location.pathname === "/" : location.pathname.startsWith(path);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* 侧边栏 */}
      <aside className="fixed inset-y-0 left-0 z-20 flex w-56 flex-col border-r bg-card">
        <div className="flex items-center gap-2 border-b px-4 py-4">
          <BrainCircuit className="h-6 w-6 text-indigo-400" />
          <div>
            <div className="text-sm font-semibold">GLM 模型测评平台</div>
            <div className="text-[10px] text-muted-foreground">LLM Benchmark Suite</div>
          </div>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto p-2 pt-3">
          {NAV_GROUPS.map((section) => (
            <div key={section.group}>
              <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                {section.group}
              </div>
              <div className="space-y-0.5">
                {section.items.map((item) => (
                  <button
                    key={item.key}
                    onClick={() => navigate(item.path)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
                      isActive(item.path)
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t p-3 text-[10px] leading-relaxed text-muted-foreground">
          全面评估自部署模型的
          <br />
          质量 · 性能 · 效率 · 响应时间
        </div>
      </aside>

      {/* 主内容 */}
      <main className="ml-56 flex-1">
        <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur px-6 py-4">
          <h1 className="text-lg font-semibold">{meta.title}</h1>
          <p className="text-xs text-muted-foreground">{meta.desc}</p>
        </header>
        <div className="p-6">
          <Routes>
            <Route path="/" element={<Dashboard onNavigate={(key) => {
              const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === key);
              navigate(item?.path ?? "/");
            }} />} />
            <Route path="/quality" element={<QualityBench />} />
            <Route path="/code" element={<CodeBench />} />
            <Route path="/longctx" element={<LongCtxBench />} />
            <Route path="/toolcall" element={<ToolCallBench />} />
            <Route path="/stability" element={<StabilityBench />} />
            <Route path="/quick" element={<QuickTest />} />
            <Route path="/perf" element={<PerfBench />} />
            <Route path="/capacity" element={<CapacityBench />} />
            <Route path="/resource" element={<ResourceMonitor />} />
            <Route path="/history" element={<HistoryView />} />
            <Route path="/compare" element={<CompareView />} />
            <Route path="/report" element={<ReportCenter />} />
            <Route path="/report/new" element={<AssessmentWizardRoute />} />
            <Route path="/report/:id" element={<ReportDetailRoute />} />
            <Route path="/modelcompare" element={<ModelCompare />} />
            <Route path="/docs" element={<DocsView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>
      <Toaster richColors position="top-right" />
    </div>
  );
}
