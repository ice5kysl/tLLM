import type {
  BenchItemDTO,
  CapacitySummary,
  CodeSummary,
  LongCtxSummary,
  ModelCapabilities,
  PerfSummary,
  QualitySummary,
  StabilitySummary,
  ToolCallSummary,
} from "@contracts/types";
import { CODE_PROBLEMS } from "@contracts/codeSuite";
import type { Conclusion, ReportMeta } from "@/lib/report";
import { gradeOf, GRADE_DESC, perfScoreOf } from "@/lib/report";
import { fmtInt, fmtMs, fmtTps } from "@/lib/format";
import ItemDetailTable from "@/components/ItemDetailTable";

interface Section {
  summary: QualitySummary | CodeSummary | PerfSummary | LongCtxSummary | ToolCallSummary | null;
  items: BenchItemDTO[];
}

function Bar({ value, color }: { value: number; color?: string }) {
  return (
    <div className="h-2.5 w-full rounded-full bg-gray-200">
      <div
        className="h-2.5 rounded-full"
        style={{
          width: `${Math.min(100, Math.max(0, value))}%`,
          background: color ?? "#4f46e5",
        }}
      />
    </div>
  );
}

function SectionTitle({ num, title }: { num: string; title: string }) {
  return (
    <h2 className="mt-10 mb-4 border-l-4 border-indigo-600 pl-3 text-lg font-bold text-gray-900">
      {num}、{title}
    </h2>
  );
}

function SubTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-6 mb-2 text-sm font-bold text-gray-800">{children}</h3>;
}

function KVTable({ rows }: { rows: [string, string][] }) {
  return (
    <table className="w-full border-collapse text-[13px]">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-b border-gray-200">
            <td className="w-44 bg-gray-50 px-3 py-2 font-medium text-gray-600">{k}</td>
            <td className="px-3 py-2 text-gray-800">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GradeBadge({ score }: { score: number }) {
  const g = gradeOf(score);
  const color =
    score >= 80 ? "#059669" : score >= 60 ? "#d97706" : "#dc2626";
  return (
    <span
      className="inline-flex items-center justify-center rounded border px-2 py-0.5 text-sm font-bold"
      style={{ color, borderColor: color }}
    >
      {g} · {GRADE_DESC[g]}
    </span>
  );
}

export default function ReportDocument({
  meta,
  quality,
  code,
  perf,
  conclusion,
  capabilities,
  capacity,
  longctx,
  toolcall,
  stability,
}: {
  meta: ReportMeta;
  quality: Section | null;
  code: Section | null;
  perf: Section | null;
  conclusion: Conclusion;
  capabilities?: ModelCapabilities | null;
  capacity?: CapacitySummary | null;
  longctx?: Section | null;
  toolcall?: Section | null;
  stability?: StabilitySummary | null;
}) {
  const q = quality?.summary as QualitySummary | null;
  const c = code?.summary as CodeSummary | null;
  const p = perf?.summary as PerfSummary | null;
  const tc = (toolcall?.summary as ToolCallSummary | null) ?? null;
  const lc = (longctx?.summary as LongCtxSummary | null) ?? null;
  const pScore = p ? perfScoreOf(p) : null;

  // 动态章节编号：按实际存在的章节顺序编号（与测评执行顺序一致）
  const CN = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三"];
  let ci = 3; // 一/二/三 固定
  const numQ = q ? CN[ci++] : null;
  const numC = c ? CN[ci++] : null;
  const numTC = tc ? CN[ci++] : null;
  const numST = stability ? CN[ci++] : null;
  const numLC = lc ? CN[ci++] : null;
  const numP = p?.latency ? CN[ci++] : null;
  const numCap = capacity ? CN[ci++] : null;
  const numConcl = CN[ci++];
  const numAppendix = CN[ci];

  const tocEntries = [
    ["一", "测评背景与目的"],
    ["二", "测评对象与环境"],
    ["三", "测评方法与指标体系"],
    numQ ? [numQ, "通用能力质量测评结果"] : null,
    numC ? [numC, "代码生成能力测评结果"] : null,
    numTC ? [numTC, "工具调用能力测评结果"] : null,
    numST ? [numST, "稳定性 / 一致性测评结果"] : null,
    numLC ? [numLC, "长上下文检索测评结果"] : null,
    numP ? [numP, "推理性能与效率测评结果"] : null,
    numCap ? [numCap, "并发容量测评结果"] : null,
    [numConcl, "综合评价与建议"],
    [numAppendix, "附录：测评明细记录"],
  ].filter(Boolean) as [string, string][];

  return (
    <div
      className="report-doc mx-auto bg-white text-gray-900 shadow-2xl"
      style={{
        maxWidth: 820,
        fontFamily: "'Noto Serif SC', 'Songti SC', 'SimSun', serif",
      }}
    >
      {/* ============ 封面 ============ */}
      <div className="page-break-avoid flex min-h-[1060px] flex-col px-16 py-14 print:min-h-[26cm]">
        <div className="flex items-start justify-between text-xs text-gray-500">
          <span>密级：内部资料 · 注意保存</span>
          <span>报告编号：{meta.reportNo}</span>
        </div>
        <div className="mt-36 text-center">
          <div className="text-[13px] tracking-[0.5em] text-gray-500">大语言模型</div>
          <h1 className="mt-4 text-4xl font-bold leading-snug text-gray-900">
            {meta.title}
          </h1>
          <div className="mx-auto mt-8 h-1 w-24 bg-indigo-600" />
          <div className="mt-8 text-lg text-gray-700">被测模型：{meta.model}</div>
        </div>
        <div className="mt-auto space-y-3 text-sm">
          <table className="mx-auto border-collapse">
            <tbody>
              {[
                ["委托单位", meta.client],
                ["测评机构", meta.org],
                ["报告日期", meta.date],
              ].map(([k, v]) => (
                <tr key={k}>
                  <td className="px-6 py-1.5 text-right text-gray-500">{k}：</td>
                  <td className="border-b border-gray-300 px-6 py-1.5 text-left font-medium min-w-56">
                    {v || "　"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pt-10 text-center text-[11px] leading-relaxed text-gray-400">
            本报告基于实测数据自动生成，测评结果仅反映测评期间被测模型在所列环境下的表现，
            <br />
            未经许可不得复制、摘编或用于其他用途。
          </p>
        </div>
      </div>

      {/* ============ 摘要 ============ */}
      <div className="page-break px-16 py-12">
        <h2 className="text-center text-xl font-bold tracking-widest">摘　　要</h2>
        <div className="mx-auto mt-3 h-0.5 w-16 bg-gray-800" />

        <div className="mt-8 flex items-center justify-center gap-8 rounded-lg border-2 border-gray-800 px-6 py-5">
          <div className="text-center">
            <div className="text-xs text-gray-500">综合得分</div>
            <div className="text-4xl font-bold tabular-nums text-indigo-700">
              {conclusion.overallScore}
              <span className="text-base font-normal text-gray-400">/100</span>
            </div>
          </div>
          <div className="h-10 w-px bg-gray-300" />
          <div className="text-center">
            <div className="text-xs text-gray-500">总体评级</div>
            <div className="mt-1 text-3xl font-bold text-indigo-700">
              {conclusion.overallGrade}
            </div>
          </div>
          <div className="h-10 w-px bg-gray-300" />
          <div className="max-w-72 text-[13px] leading-relaxed text-gray-700">
            {conclusion.overview}
          </div>
        </div>

        <SubTitle>测评结果一览</SubTitle>
        <table className="w-full border-collapse border border-gray-300 text-[13px]">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-gray-300 px-3 py-2 text-left font-bold">测评维度</th>
              <th className="border border-gray-300 px-3 py-2 text-center font-bold">得分</th>
              <th className="border border-gray-300 px-3 py-2 text-center font-bold">评级</th>
              <th className="border border-gray-300 px-3 py-2 text-left font-bold">关键指标</th>
            </tr>
          </thead>
          <tbody>
            {q && (
              <tr>
                <td className="border border-gray-300 px-3 py-2">通用能力质量</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">
                  {q.score}/100
                </td>
                <td className="border border-gray-300 px-3 py-2 text-center">
                  <GradeBadge score={q.score} />
                </td>
                <td className="border border-gray-300 px-3 py-2">
                  {q.total} 题通过 {q.passed} 题
                </td>
              </tr>
            )}
            {c && (
              <tr>
                <td className="border border-gray-300 px-3 py-2">代码生成能力</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">
                  {c.pass1}/100
                </td>
                <td className="border border-gray-300 px-3 py-2 text-center">
                  <GradeBadge score={c.pass1} />
                </td>
                <td className="border border-gray-300 px-3 py-2">
                  pass@1 {c.pass1}%
                  {c.samplesPerProblem > 1 && ` · pass@${c.samplesPerProblem} ${c.passk}%`}
                </td>
              </tr>
            )}
            {p?.latency && pScore !== null && (
              <tr>
                <td className="border border-gray-300 px-3 py-2">推理性能与效率</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">
                  {pScore}/100
                </td>
                <td className="border border-gray-300 px-3 py-2 text-center">
                  <GradeBadge score={pScore} />
                </td>
                <td className="border border-gray-300 px-3 py-2">
                  TTFT {fmtMs(p.latency.avgTtftMs)} · 解码 {p.latency.avgTps} tok/s
                  {p.stress && ` · 吞吐 ${fmtInt(p.stress.throughputTps)} tok/s`}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <SubTitle>主要发现</SubTitle>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-gray-700">
          {conclusion.findings.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ol>

        <SubTitle>主要建议</SubTitle>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-gray-700">
          {conclusion.suggestions.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>

      {/* ============ 目录 ============ */}
      <div className="page-break px-16 py-12">
        <h2 className="text-center text-xl font-bold tracking-widest">目　　录</h2>
        <div className="mx-auto mt-3 h-0.5 w-16 bg-gray-800" />
        <div className="mx-auto mt-8 max-w-md space-y-2.5 text-sm text-gray-700">
          {tocEntries.map(([num, title]) => (
            <div key={num} className="flex items-baseline gap-2">
              <span className="font-medium">{num}、{title}</span>
              <span className="flex-1 border-b border-dotted border-gray-400" />
            </div>
          ))}
        </div>
      </div>

      {/* ============ 正文 ============ */}
      <div className="page-break px-16 py-12">
        <SectionTitle num="一" title="测评背景与目的" />
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          为客观评估被测模型「{meta.model}」在实际业务环境中的适用性，受 {meta.client || "委托单位"}{" "}
          委托，{meta.org || "测评机构"} 对被测模型开展了系统性综合测评。本次测评围绕通用能力质量、
          代码生成能力、推理性能与效率三个维度展开，通过标准化基准题目、真实代码执行验证与多轮压力测试，
          量化评估模型的能力水平与服务质量，为模型的部署决策、场景选型与后续优化提供数据依据。
        </p>

        <SectionTitle num="二" title="测评对象与环境" />
        <KVTable
          rows={[
            ["被测模型", meta.model],
            ["部署方式", meta.environment || "私有化部署（OpenAI 兼容接口）"],
            ...(capabilities?.maxModelLen
              ? ([["最大上下文长度", `${capabilities.maxModelLen.toLocaleString()} tokens`]] as [string, string][])
              : []),
            ...(capabilities
              ? ([["量化信息", capabilities.quantization]] as [string, string][])
              : []),
            ["委托单位", meta.client || "—"],
            ["测评机构", meta.org || "—"],
            ["测评时间", meta.date],
            ["报告编号", meta.reportNo],
          ]}
        />

        {capabilities && (
          <>
            <SubTitle>模型能力画像（实测探测）</SubTitle>
            <table className="w-full border-collapse border border-gray-300 text-[13px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-3 py-2 text-left font-bold">能力项</th>
                  <th className="border border-gray-300 px-3 py-2 text-center font-bold w-28">是否支持</th>
                  <th className="border border-gray-300 px-3 py-2 text-left font-bold">说明</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    name: "思考链（Thinking）",
                    ok: capabilities.supportsThinking,
                    desc: capabilities.supportsThinking
                      ? capabilities.thinkingToggleable
                        ? "支持，且可通过 enable_thinking 参数开关"
                        : "支持，推理过程独立输出"
                      : "未检测到",
                  },
                  {
                    name: "工具调用（Tool / Function Calling）",
                    ok: capabilities.supportsToolCall,
                    desc: capabilities.supportsToolCall
                      ? "支持，能按 JSON Schema 生成结构化工具调用"
                      : "未检测到",
                  },
                  {
                    name: "流式输出（Streaming）",
                    ok: capabilities.supportsStreaming,
                    desc: capabilities.supportsStreaming ? "支持 SSE 流式增量输出" : "不支持",
                  },
                  {
                    name: "前缀缓存（Prefix Caching）",
                    ok: !!capabilities.prefixCaching,
                    desc:
                      capabilities.prefixCaching === null
                        ? "未检测到"
                        : capabilities.prefixCaching
                          ? "已开启，可加速重复前缀请求"
                          : "未开启",
                  },
                  ...(capabilities.kvCacheTokens
                    ? [
                        {
                          name: "KV 缓存容量（并发参考）",
                          ok: true,
                          desc: `GPU KV 缓存约 ${capabilities.kvCacheTokens.toLocaleString()} tokens（${capabilities.kvCacheBlocks} 块），GPU 显存利用率上限 ${capabilities.gpuMemoryUtilization ?? "—"}%`,
                        },
                      ]
                    : []),
                ].map((row) => (
                  <tr key={row.name}>
                    <td className="border border-gray-300 px-3 py-2">{row.name}</td>
                    <td
                      className="border border-gray-300 px-3 py-2 text-center font-medium"
                      style={{ color: row.ok ? "#059669" : "#6b7280" }}
                    >
                      {row.ok ? "支持" : "不支持"}
                    </td>
                    <td className="border border-gray-300 px-3 py-2 text-gray-600">{row.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <SectionTitle num="三" title="测评方法与指标体系" />
        <SubTitle>通用能力质量测评</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          采用内置标准化基准题库，覆盖数学推理、逻辑推理、常识知识、代码能力、指令遵循、中文理解六个能力维度。
          每道题目配置规则评分器（数值匹配、关键词、正则表达式、JSON 结构校验、字数约束等），
          对模型最终输出进行自动化判分，按维度与整体计算通过率得分（满分 100 分）。
        </p>
        <SubTitle>代码生成能力测评（HumanEval 风格）</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          要求模型根据自然语言描述生成可运行的 Python 函数，生成的代码在隔离执行环境中运行预设的单元测试断言，
          全部通过方判定为正确。指标包括 pass@1（单次采样正确率）与 pass@k（k 次采样至少一次正确的题目占比），
          并按难度档（简单/中等/困难）分层统计。
        </p>
        <SubTitle>推理性能与效率测评</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          通过流式接口逐 Token 计时，测量首 Token 延迟（TTFT）、完整响应时间、解码速度（tok/s）的平均值与
          P50/P95 分位数；通过长文本输入测量预填充（Prefill）速度；通过并发请求压测测量系统总吞吐、
          请求速率（QPS）、延迟分位数与请求成功率。
        </p>
        <SubTitle>工具调用能力测评</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          提供真实的 JSON Schema 工具定义（天气、搜索、订票、计算、用户创建等），覆盖单工具调用、
          多工具选择、嵌套参数三类场景，对模型生成的函数名与参数逐项进行结构化校验（必填参数、参数值、参数类型），
          计算工具调用准确率。
        </p>
        <SubTitle>稳定性 / 一致性测评</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          对同一 Prompt 以 temperature=0 重复请求 N 次，统计输出完全一致率与逐样本两两文本相似度
          （字符 bigram Dice 系数），并按相似度阈值聚类得到不同答案数量，量化部署的输出确定性水平。
        </p>
        <SubTitle>长上下文检索测评（大海捞针）</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">
          在不同长度（4K–64K tokens）的上下文中按不同深度位置（10%–90%）植入随机密钥（"针"），
          要求模型从全文检索并复述该密钥，逐组合判定命中情况，计算检索准确率与全通过最大上下文长度，
          评估标称上下文的实际可用程度。
        </p>
      </div>

      {/* ============ 质量测评结果 ============ */}
      {q && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numQ ?? ""} title="通用能力质量测评结果" />
          <div className="flex items-center gap-6 rounded border border-gray-300 p-4">
            <div>
              <div className="text-xs text-gray-500">综合得分</div>
              <div className="text-3xl font-bold text-indigo-700 tabular-nums">
                {q.score}<span className="text-sm font-normal text-gray-400">/100</span>
              </div>
            </div>
            <GradeBadge score={q.score} />
            <div className="text-[13px] text-gray-600">
              共 {q.total} 题，通过 {q.passed} 题 · 平均响应 {fmtMs(q.avgTotalMs)} ·
              平均解码 {fmtTps(q.avgTps)}
            </div>
          </div>

          <SubTitle>分能力维度得分</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[13px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-3 py-2 text-left font-bold">能力维度</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold w-24">通过情况</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold w-20">得分</th>
                <th className="border border-gray-300 px-3 py-2 text-left font-bold w-56">得分分布</th>
              </tr>
            </thead>
            <tbody>
              {q.categories.map((cat) => (
                <tr key={cat.key}>
                  <td className="border border-gray-300 px-3 py-2">{cat.label}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">
                    {cat.passed}/{cat.total}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-medium tabular-nums">
                    {cat.score}
                  </td>
                  <td className="border border-gray-300 px-3 py-2">
                    <Bar value={cat.score} color={cat.score >= 80 ? "#059669" : cat.score >= 60 ? "#d97706" : "#dc2626"} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <SubTitle>未通过题目分析</SubTitle>
          {quality!.items.filter((i) => !i.passed).length === 0 ? (
            <p className="text-[13px] text-gray-700">本次测评全部题目通过，未发现异常。</p>
          ) : (
            <table className="w-full border-collapse border border-gray-300 text-[12px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">题目</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">期望</th>
                  <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">判分说明</th>
                </tr>
              </thead>
              <tbody>
                {quality!.items
                  .filter((i) => !i.passed)
                  .map((i) => (
                    <tr key={i.id}>
                      <td className="border border-gray-300 px-2 py-1.5">{i.label}</td>
                      <td className="border border-gray-300 px-2 py-1.5">{i.expected}</td>
                      <td className="border border-gray-300 px-2 py-1.5 text-gray-600">
                        {i.gradeDetail ?? "—"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}

          <div className="no-print">
            <ItemDetailTable title="逐题完整明细（点击展开 Prompt / 回答 / 判分）" items={quality!.items} />
          </div>
        </div>
      )}

      {/* ============ 代码测评结果 ============ */}
      {c && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numC ?? ""} title="代码生成能力测评结果" />
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded border border-gray-300 p-4 text-center">
              <div className="text-xs text-gray-500">pass@1（单次正确率）</div>
              <div className="mt-1 text-3xl font-bold text-indigo-700 tabular-nums">{c.pass1}%</div>
            </div>
            {c.samplesPerProblem > 1 && (
              <div className="rounded border border-gray-300 p-4 text-center">
                <div className="text-xs text-gray-500">pass@{c.samplesPerProblem}</div>
                <div className="mt-1 text-3xl font-bold text-indigo-700 tabular-nums">{c.passk}%</div>
              </div>
            )}
            <div className="rounded border border-gray-300 p-4 text-center">
              <div className="text-xs text-gray-500">通过样本 / 总样本</div>
              <div className="mt-1 text-3xl font-bold text-gray-800 tabular-nums">
                {c.passedSamples}<span className="text-base text-gray-400">/{c.totalSamples}</span>
              </div>
            </div>
          </div>

          <SubTitle>分难度统计</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[13px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-3 py-2 text-left font-bold">难度档</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold">题目数</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold">通过题数</th>
                <th className="border border-gray-300 px-3 py-2 text-left font-bold w-64">通过率</th>
              </tr>
            </thead>
            <tbody>
              {c.byDifficulty.map((d) => (
                <tr key={d.difficulty}>
                  <td className="border border-gray-300 px-3 py-2">{d.difficulty}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{d.problems}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{d.solved}</td>
                  <td className="border border-gray-300 px-3 py-2">
                    <Bar value={(d.solved / Math.max(1, d.problems)) * 100} color="#059669" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <SubTitle>逐题通过情况</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[12px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">题目</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-16">难度</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-28">样本通过率</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-20">结论</th>
              </tr>
            </thead>
            <tbody>
              {CODE_PROBLEMS.map((prob) => {
                const samples = code!.items.filter((i) => i.kind === prob.id);
                if (samples.length === 0) return null;
                const passed = samples.filter((i) => i.passed).length;
                const ok = passed > 0;
                return (
                  <tr key={prob.id}>
                    <td className="border border-gray-300 px-2 py-1.5">
                      {prob.name}
                      <span className="ml-1 text-gray-400">({prob.signature})</span>
                    </td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center">{prob.difficulty}</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">
                      {passed}/{samples.length}
                    </td>
                    <td
                      className="border border-gray-300 px-2 py-1.5 text-center font-medium"
                      style={{ color: ok ? "#059669" : "#dc2626" }}
                    >
                      {ok ? "通过" : "未通过"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="no-print">
            <ItemDetailTable title="逐样本完整明细（点击展开 Prompt / 生成代码 / 判定）" items={code!.items} />
          </div>
        </div>
      )}

      {/* ============ 工具调用测评结果 ============ */}
      {tc && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numTC ?? ""} title="工具调用能力测评结果" />
          <div className="flex items-center gap-6 rounded border border-gray-300 p-4">
            <div>
              <div className="text-xs text-gray-500">工具调用准确率</div>
              <div className="text-3xl font-bold text-indigo-700 tabular-nums">
                {tc.accuracy}<span className="text-sm font-normal text-gray-400">%</span>
              </div>
            </div>
            <div className="text-[13px] text-gray-600">
              共 {tc.total} 题通过 {tc.passed} 题，覆盖单工具调用、多工具选择、嵌套参数三类场景
            </div>
          </div>
          <SubTitle>分场景统计</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[13px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-3 py-2 text-left font-bold">场景分类</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold w-28">通过情况</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold w-28">准确率</th>
              </tr>
            </thead>
            <tbody>
              {tc.categories.map((cat) => (
                <tr key={cat.key}>
                  <td className="border border-gray-300 px-3 py-2">{cat.label}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{cat.passed}/{cat.total}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center tabular-nums font-medium" style={{ color: cat.score >= 90 ? "#059669" : cat.score >= 60 ? "#d97706" : "#dc2626" }}>
                    {cat.score}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {toolcall && (
            <>
              <SubTitle>逐题明细</SubTitle>
              <table className="w-full border-collapse border border-gray-300 text-[12px]">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">题目</th>
                    <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-24">分类</th>
                    <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-16">结果</th>
                    <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">判分说明</th>
                  </tr>
                </thead>
                <tbody>
                  {[...toolcall.items].sort((a, b) => a.id - b.id).map((i) => (
                    <tr key={i.id}>
                      <td className="border border-gray-300 px-2 py-1.5">{i.label}</td>
                      <td className="border border-gray-300 px-2 py-1.5 text-center">{i.difficulty ?? "—"}</td>
                      <td className="border border-gray-300 px-2 py-1.5 text-center font-medium" style={{ color: i.passed ? "#059669" : "#dc2626" }}>
                        {i.passed ? "通过" : "未通过"}
                      </td>
                      <td className="border border-gray-300 px-2 py-1.5 text-gray-600">{i.gradeDetail ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="no-print">
                <ItemDetailTable title="逐题完整明细（点击展开 Prompt / 调用内容 / 判分）" items={toolcall.items} />
              </div>
            </>
          )}
        </div>
      )}

      {/* ============ 稳定性测评结果 ============ */}
      {stability && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numST ?? ""} title="稳定性 / 一致性测评结果" />
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded border border-gray-300 p-4 text-center">
              <div className="text-xs text-gray-500">整体一致性</div>
              <div className="mt-1 text-3xl font-bold text-indigo-700 tabular-nums">{stability.overallConsistency}%</div>
            </div>
            <div className="rounded border border-gray-300 p-4 text-center">
              <div className="text-xs text-gray-500">完全一致率</div>
              <div className="mt-1 text-3xl font-bold text-indigo-700 tabular-nums">{stability.exactMatchRate}%</div>
            </div>
            <div className="rounded border border-gray-300 p-4 text-center">
              <div className="text-xs text-gray-500">平均相似度</div>
              <div className="mt-1 text-3xl font-bold text-indigo-700 tabular-nums">
                {stability.avgSimilarity <= 1 ? Math.round(stability.avgSimilarity * 100) : stability.avgSimilarity}%
              </div>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-gray-700 indent-7">
            对同一 Prompt 以 temperature={stability.temperature} 重复请求 {stability.n} 次，共 {stability.promptCount} 个 Prompt。
            整体一致性反映部署的输出确定性：值越高表示相同输入下输出越稳定，越适合对可复现性要求高的生产场景。
          </p>
          <SubTitle>各 Prompt 一致性明细</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[12px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1.5 text-left font-bold">Prompt</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-20">不同答案数</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-20">完全一致率</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold w-20">一致性得分</th>
              </tr>
            </thead>
            <tbody>
              {stability.results.map((r, idx) => (
                <tr key={idx}>
                  <td className="border border-gray-300 px-2 py-1.5">{r.prompt.length > 40 ? r.prompt.slice(0, 40) + "…" : r.prompt}</td>
                  <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{r.distinctAnswers}</td>
                  <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{r.exactMatchRate}%</td>
                  <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums font-medium" style={{ color: r.consistencyScore >= 90 ? "#059669" : r.consistencyScore >= 60 ? "#d97706" : "#dc2626" }}>
                    {r.consistencyScore}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ============ 长上下文测评结果 ============ */}
      {lc && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numLC ?? ""} title="长上下文检索测评结果" />
          <div className="flex items-center gap-6 rounded border border-gray-300 p-4">
            <div>
              <div className="text-xs text-gray-500">大海捞针检索准确率</div>
              <div className="text-3xl font-bold text-indigo-700 tabular-nums">
                {lc.accuracy}<span className="text-sm font-normal text-gray-400">%</span>
              </div>
            </div>
            <div className="text-[13px] text-gray-600">
              {lc.passed}/{lc.total} 组合命中
              {lc.maxLenFullyPassed > 0 && <> · 全通过最大长度 {(lc.maxLenFullyPassed / 1000).toFixed(0)}K tokens</>}
              {lc.avgTtftMs != null && <> · 平均 TTFT {fmtMs(lc.avgTtftMs)}</>}
            </div>
          </div>
          <SubTitle>长度 × 深度命中矩阵（绿=命中，红=未命中）</SubTitle>
          {(() => {
            const lengths = Array.from(new Set(lc.cells.map((c) => c.contextLen))).sort((a, b) => a - b);
            const depths = Array.from(new Set(lc.cells.map((c) => c.depthPct))).sort((a, b) => a - b);
            return (
              <table className="w-full border-collapse border border-gray-300 text-[12px]">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">长度 \ 深度</th>
                    {depths.map((d) => (
                      <th key={d} className="border border-gray-300 px-2 py-1.5 text-center font-bold">{d}%</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lengths.map((len) => (
                    <tr key={len}>
                      <td className="border border-gray-300 px-2 py-1.5 text-center font-medium tabular-nums">{(len / 1000).toFixed(0)}K</td>
                      {depths.map((d) => {
                        const cell = lc.cells.find((c) => c.contextLen === len && c.depthPct === d);
                        return (
                          <td
                            key={d}
                            className="border border-gray-300 px-2 py-1.5 text-center font-medium"
                            style={{
                              background: cell?.passed ? "#d1fae5" : "#fee2e2",
                              color: cell?.passed ? "#065f46" : "#991b1b",
                            }}
                          >
                            {cell ? (cell.passed ? "✓" : "✗") : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}

          {longctx?.items && longctx.items.length > 0 && (
            <div className="no-print">
              <ItemDetailTable title="逐组合完整明细（点击展开植入文本 / 回答 / 判分）" items={longctx.items} />
            </div>
          )}
        </div>
      )}

      {/* ============ 性能测评结果 ============ */}
      {p?.latency && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numP ?? ""} title="推理性能与效率测评结果" />
          <SubTitle>延迟与解码速度（{p.latency.rounds} 轮串行测试）</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[13px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-3 py-2 text-left font-bold">指标</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold">平均值</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold">P50</th>
                <th className="border border-gray-300 px-3 py-2 text-center font-bold">P95</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-gray-300 px-3 py-2">首 Token 延迟（TTFT）</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.avgTtftMs)}</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.p50TtftMs)}</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.p95TtftMs)}</td>
              </tr>
              <tr>
                <td className="border border-gray-300 px-3 py-2">完整响应时间</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.avgTotalMs)}</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.p50TotalMs)}</td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums">{fmtMs(p.latency.p95TotalMs)}</td>
              </tr>
              <tr>
                <td className="border border-gray-300 px-3 py-2">
                  解码速度（区间 {p.latency.minTps}–{p.latency.maxTps} tok/s）
                </td>
                <td className="border border-gray-300 px-3 py-2 text-center tabular-nums" colSpan={3}>
                  {p.latency.avgTps} tok/s
                </td>
              </tr>
            </tbody>
          </table>

          {p.prefill && (
            <>
              <SubTitle>长文本预填充（Prefill）</SubTitle>
              <KVTable
                rows={[
                  ["输入长度", `${fmtInt(p.prefill.promptTokens)} tokens`],
                  ["首 Token 延迟", fmtMs(p.prefill.ttftMs)],
                  ["预填充速度", `${fmtInt(p.prefill.prefillTps)} tok/s`],
                ]}
              />
            </>
          )}

          {p.stress && (
            <>
              <SubTitle>并发吞吐压测（并发数 {p.stress.concurrency}，共 {p.stress.requests} 个请求）</SubTitle>
              <KVTable
                rows={[
                  ["系统总吞吐", `${fmtInt(p.stress.throughputTps)} tok/s`],
                  ["请求速率（QPS）", `${p.stress.qps} req/s`],
                  ["请求成功率", `${p.stress.succeeded}/${p.stress.requests}（${Math.round((p.stress.succeeded / Math.max(1, p.stress.requests)) * 100)}%）`],
                  ["平均 / P50 / P95 延迟", `${fmtMs(p.stress.avgLatencyMs)} / ${fmtMs(p.stress.p50LatencyMs)} / ${fmtMs(p.stress.p95LatencyMs)}`],
                  ["并发下平均 TTFT", fmtMs(p.stress.avgTtftMs)],
                  ["压测总时长", fmtMs(p.stress.wallMs)],
                ]}
              />
            </>
          )}
        </div>
      )}

      {/* ============ 容量测评结果 ============ */}
      {capacity && (
        <div className="page-break px-16 py-12">
          <SectionTitle num={numCap ?? ""} title="并发容量测评结果" />
          <div className="flex items-center gap-6 rounded border border-gray-300 p-4">
            <div>
              <div className="text-xs text-gray-500">建议最大并发（同时使用人数）</div>
              <div className="text-3xl font-bold text-indigo-700 tabular-nums">
                {capacity.recommendedConcurrency}<span className="text-base font-normal text-gray-400"> 人</span>
              </div>
            </div>
            <div className="text-[13px] text-gray-600">
              峰值总吞吐 {capacity.peakThroughputTps.toLocaleString()} tok/s（并发 {capacity.peakConcurrency} 档）
              {capacity.saturationConcurrency && <> · 吞吐饱和拐点 并发 {capacity.saturationConcurrency}</>}
              {capacity.kneeConcurrency && <> · 延迟拐点 并发 {capacity.kneeConcurrency}</>}
            </div>
          </div>
          <SubTitle>并发阶梯详细数据</SubTitle>
          <table className="w-full border-collapse border border-gray-300 text-[12px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">并发</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">成功/总数</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">总吞吐 tok/s</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">QPS</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">平均TTFT</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">P95延迟</th>
                <th className="border border-gray-300 px-2 py-1.5 text-center font-bold">每用户tok/s</th>
              </tr>
            </thead>
            <tbody>
              {capacity.steps.map((s) => {
                const over = s.p95LatencyMs > capacity.latencyThresholdMs;
                return (
                  <tr key={s.concurrency}>
                    <td className="border border-gray-300 px-2 py-1.5 text-center font-medium tabular-nums">{s.concurrency}</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{s.succeeded}/{s.requests}</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums text-emerald-700 font-medium">{s.throughputTps}</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{s.qps}</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{(s.avgTtftMs / 1000).toFixed(2)}s</td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums" style={over ? { color: "#dc2626", fontWeight: 600 } : undefined}>
                      {(s.p95LatencyMs / 1000).toFixed(1)}s
                    </td>
                    <td className="border border-gray-300 px-2 py-1.5 text-center tabular-nums">{s.avgPerUserTps}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-gray-500">
            注：标红的 P95 延迟超过可接受上限（{capacity.latencyThresholdMs / 1000}s）。建议并发为延迟达标（P95 ≤ {capacity.latencyThresholdMs / 1000}s、TTFT ≤ {capacity.ttftThresholdMs / 1000}s）且错误率 ≤ {capacity.maxErrorRatePct}% 内吞吐最大的并发档。
          </p>
        </div>
      )}

      {/* ============ 综合评价 ============ */}
      <div className="page-break px-16 py-12">
        <SectionTitle num={numConcl} title="综合评价与建议" />
        <SubTitle>综合评价</SubTitle>
        <p className="text-[13px] leading-relaxed text-gray-700 indent-7">{conclusion.overview}</p>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-gray-700">
          {conclusion.findings.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ol>
        <SubTitle>改进与落地建议</SubTitle>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-gray-700">
          {conclusion.suggestions.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>

      {/* ============ 附录 ============ */}
      <div className="page-break px-16 py-12">
        <SectionTitle num={numAppendix} title="附录：测评明细记录" />
        {quality && (
          <>
            <SubTitle>附表 1　质量测评逐题明细</SubTitle>
            <table className="w-full border-collapse border border-gray-300 text-[11px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-2 py-1 text-left font-bold">题目</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-14">难度</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-14">结果</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-20">TTFT</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-20">响应时间</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-20">解码速度</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-16">输出Tokens</th>
                </tr>
              </thead>
              <tbody>
                {[...quality.items].sort((a, b) => a.id - b.id).map((i) => (
                  <tr key={i.id}>
                    <td className="border border-gray-300 px-2 py-1">{i.label}</td>
                    <td className="border border-gray-300 px-2 py-1 text-center">{i.difficulty ?? "—"}</td>
                    <td
                      className="border border-gray-300 px-2 py-1 text-center font-medium"
                      style={{ color: i.passed ? "#059669" : "#dc2626" }}
                    >
                      {i.passed ? "通过" : "未通过"}
                    </td>
                    <td className="border border-gray-300 px-2 py-1 text-center tabular-nums">{fmtMs(i.ttftMs)}</td>
                    <td className="border border-gray-300 px-2 py-1 text-center tabular-nums">{fmtMs(i.totalMs)}</td>
                    <td className="border border-gray-300 px-2 py-1 text-center tabular-nums">{fmtTps(i.decodeTps)}</td>
                    <td className="border border-gray-300 px-2 py-1 text-center tabular-nums">{fmtInt(i.completionTokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {code && (
          <>
            <SubTitle>附表 2　代码测评逐样本明细</SubTitle>
            <table className="w-full border-collapse border border-gray-300 text-[11px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-300 px-2 py-1 text-left font-bold">样本</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-14">结果</th>
                  <th className="border border-gray-300 px-2 py-1 text-left font-bold">判定说明</th>
                  <th className="border border-gray-300 px-2 py-1 text-center font-bold w-20">响应时间</th>
                </tr>
              </thead>
              <tbody>
                {[...code.items].sort((a, b) => a.id - b.id).map((i) => (
                  <tr key={i.id}>
                    <td className="border border-gray-300 px-2 py-1">{i.label}</td>
                    <td
                      className="border border-gray-300 px-2 py-1 text-center font-medium"
                      style={{ color: i.passed ? "#059669" : "#dc2626" }}
                    >
                      {i.passed ? "通过" : "未通过"}
                    </td>
                    <td className="border border-gray-300 px-2 py-1 text-gray-600">{i.gradeDetail ?? "—"}</td>
                    <td className="border border-gray-300 px-2 py-1 text-center tabular-nums">{fmtMs(i.totalMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* 签署区 */}
        <div className="mt-16 grid grid-cols-3 gap-8 text-[13px] text-gray-700">
          {[
            ["测评人", meta.tester],
            ["审核人", meta.reviewer],
            ["日期", meta.date],
          ].map(([k, v]) => (
            <div key={k} className="flex items-end gap-2">
              <span>{k}：</span>
              <span className="flex-1 border-b border-gray-400 pb-1 text-center">{v || "　"}</span>
            </div>
          ))}
        </div>
        <p className="mt-12 text-center text-[11px] text-gray-400">
          —— 本报告由 GLM 模型测评平台自动生成，数据来源于云端测评记录 ——
        </p>
      </div>
    </div>
  );
}
