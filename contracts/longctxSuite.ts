/**
 * 长上下文检索测评（大海捞针 Needle-in-Haystack）。
 * 在不同上下文长度 × 不同深度埋入一个隐藏事实（针），测模型能否找回。
 */
export interface LongCtxCase {
  id: string;
  contextLen: number; // 目标上下文长度（字符）
  depthPct: number; // 针插入深度百分比 0-100
  needle: string;
  question: string;
  keyword: string; // 判分关键词
}

/** 填充段落池（中文，中性技术叙述，不含答案线索） */
const FILLER_PARAS = [
  "数据仓库的分层设计通常包括操作数据层、明细数据层、汇总数据层与应用数据层，每一层承担不同的数据处理职责，通过逐层抽象提升数据的复用性与一致性。",
  "在分布式系统中，一致性协议的选择需要权衡可用性与分区容错性，常见的实现包括基于领导者选举的共识算法与基于 gossip 的最终一致性同步机制。",
  "索引是数据库查询加速的核心手段，B+ 树因其矮胖的树形结构与有序叶子链表，非常适合范围查询与排序场景，而哈希索引则更适合等值查询。",
  "容器化技术通过命名空间与控制组实现进程级隔离与资源限制，配合镜像分层存储与联合文件系统，大幅提升了应用交付与部署的一致性。",
  "缓存策略的设计需要考虑穿透、击穿与雪崩三类典型问题，常用手段包括空值缓存、互斥锁重建、随机过期时间以及多级缓存架构。",
  "消息队列通过异步解耦提升系统的伸缩性与削峰能力，但需要妥善处理消息丢失、重复消费与顺序性保障等可靠性问题。",
  "服务治理涵盖服务注册发现、负载均衡、熔断降级、限流与灰度发布等能力，是微服务架构稳定运行的重要基础设施。",
  "日志、指标与链路追踪构成可观测性的三大支柱，通过统一的采集、存储与分析平台，帮助工程师快速定位分布式环境中的异常根因。",
  "查询优化器基于统计信息与代价模型选择执行计划，合理的表连接顺序、索引下推与谓词下推能显著降低查询的计算与 IO 开销。",
  "持续集成与持续交付通过自动化的构建、测试与部署流水线，缩短代码从提交到上线的周期，同时以质量门禁保障发布的可靠性。",
  "向量数据库将非结构化数据映射为高维向量并建立近似最近邻索引，广泛应用于语义检索、推荐系统与大模型的检索增强生成场景。",
  "读写分离通过将查询流量分发到只读副本缓解主库压力，但需要评估复制延迟对数据一致性的影响，并为强一致读场景预留主库路由。",
];

function buildContext(needle: string, targetLen: number, depthPct: number): string {
  const parts: string[] = [];
  let len = 0;
  let i = 0;
  while (len < targetLen) {
    const para = FILLER_PARAS[i % FILLER_PARAS.length];
    parts.push(para);
    len += para.length;
    i++;
  }
  const insertAt = Math.max(1, Math.round((depthPct / 100) * parts.length));
  parts.splice(Math.min(insertAt, parts.length - 1), 0, needle);
  return parts.join("\n\n");
}

const NEEDLES = [
  {
    key: "红星",
    needle:
      "在本批次内部测试中，编号为 X-7749 的验证模块最终确认的合格阈值被记录为「红星-2971」，该数值仅用于本次校准，不对外公开。",
    question: "编号为 X-7749 的验证模块最终确认的合格阈值是什么？请只回答该阈值的完整代号。",
    keyword: "红星-2971",
  },
  {
    key: "蓝鲸",
    needle:
      "运维手册第 12 章补充条款注明：灾备集群的口令暗号为「蓝鲸-4408」，仅在跨机房切换演练时使用，演练结束后立即作废。",
    question: "灾备集群在跨机房切换演练时使用的口令暗号是什么？请只回答该暗号的完整代号。",
    keyword: "蓝鲸-4408",
  },
  {
    key: "银杏",
    needle:
      "项目组内部约定：第三代调度引擎的内部代号为「银杏-5523」，该代号尚未在任何正式文档中披露，仅用于里程碑沟通。",
    question: "第三代调度引擎的内部代号是什么？请只回答该代号的完整名称。",
    keyword: "银杏-5523",
  },
  {
    key: "极光",
    needle:
      "灰度发布记录显示：本次实验的配置指纹为「极光-6619」，用于在回滚时快速定位对应的参数快照。",
    question: "本次灰度实验用于回滚定位的配置指纹是什么？请只回答该指纹的完整代号。",
    keyword: "极光-6619",
  },
];

export interface LongCtxConfig {
  lengths: number[]; // 上下文长度档位
  depths: number[]; // 深度档位
}

export function buildLongCtxCases(config: LongCtxConfig): LongCtxCase[] {
  const cases: LongCtxCase[] = [];
  let n = 0;
  for (const len of config.lengths) {
    for (const depth of config.depths) {
      const nd = NEEDLES[n % NEEDLES.length];
      n++;
      cases.push({
        id: `L${len / 1000}k-D${depth}`,
        contextLen: len,
        depthPct: depth,
        needle: nd.needle,
        question: nd.question,
        keyword: nd.keyword,
      });
    }
  }
  return cases;
}

export function buildPrompt(c: LongCtxCase): string {
  const ctx = buildContext(c.needle, c.contextLen, c.depthPct);
  return `请仔细阅读以下技术文档内容，文档中隐藏了一个特定的事实信息。\n\n===== 文档开始 =====\n${ctx}\n===== 文档结束 =====\n\n问题：${c.question}\n\n要求：只回答代号本身，不要输出任何解释、推理或多余文字。`;
}

export const LONGCTX_LENGTHS = [
  { value: 4000, label: "4K" },
  { value: 16000, label: "16K" },
  { value: 32000, label: "32K" },
  { value: 64000, label: "64K" },
];
export const LONGCTX_DEPTHS = [10, 25, 50, 75, 90];
