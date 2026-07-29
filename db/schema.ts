import {
  mysqlTable,
  mysqlEnum,
  serial,
  varchar,
  text,
  timestamp,
  bigint,
  int,
  float,
  boolean,
  json,
} from "drizzle-orm/mysql-core";

export const settings = mysqlTable("settings", {
  key: varchar("key", { length: 128 }).primaryKey(),
  value: json("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const benchRuns = mysqlTable("bench_runs", {
  id: serial("id").primaryKey(),
  type: mysqlEnum("type", ["quality", "perf", "code", "capacity", "longctx", "stability", "toolcall", "modelcompare"]).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  status: mysqlEnum("status", [
    "pending",
    "running",
    "completed",
    "failed",
    "stopped",
  ])
    .notNull()
    .default("pending"),
  progress: int("progress").notNull().default(0),
  total: int("total").notNull().default(0),
  config: json("config").notNull(),
  summary: json("summary"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  finishedAt: timestamp("finished_at"),
});

export const benchItems = mysqlTable("bench_items", {
  id: serial("id").primaryKey(),
  runId: bigint("run_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => benchRuns.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 64 }).notNull(), // 质量题 category / 性能项 latency|prefill|stress
  label: varchar("label", { length: 255 }).notNull(),
  difficulty: varchar("difficulty", { length: 32 }),
  prompt: text("prompt"),
  expected: text("expected"),
  answer: text("answer"),
  reasoning: text("reasoning"),
  passed: boolean("passed"),
  gradeDetail: varchar("grade_detail", { length: 512 }),
  ttftMs: float("ttft_ms"),
  totalMs: float("total_ms"),
  promptTokens: int("prompt_tokens"),
  completionTokens: int("completion_tokens"),
  reasoningTokens: int("reasoning_tokens"),
  decodeTps: float("decode_tps"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const machineMetrics = mysqlTable("machine_metrics", {
  id: serial("id").primaryKey(),
  hostname: varchar("hostname", { length: 255 }),
  cpuPercent: float("cpu_percent"),
  memUsedMb: int("mem_used_mb"),
  memTotalMb: int("mem_total_mb"),
  memPercent: float("mem_percent"),
  gpuName: varchar("gpu_name", { length: 255 }),
  gpuUtilPercent: float("gpu_util_percent"),
  gpuMemUsedMb: int("gpu_mem_used_mb"),
  gpuMemTotalMb: int("gpu_mem_total_mb"),
  gpuTempC: float("gpu_temp_c"),
  gpuPowerW: float("gpu_power_w"),
  sampledAt: timestamp("sampled_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const reports = mysqlTable("reports", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  reportNo: varchar("report_no", { length: 64 }).notNull(),
  client: varchar("client", { length: 255 }),
  org: varchar("org", { length: 255 }),
  tester: varchar("tester", { length: 128 }),
  reviewer: varchar("reviewer", { length: 128 }),
  environment: varchar("environment", { length: 512 }),
  status: mysqlEnum("status", [
    "pending",
    "running",
    "completed",
    "failed",
    "stopped",
  ])
    .notNull()
    .default("pending"),
  progress: int("progress").notNull().default(0),
  total: int("total").notNull().default(0),
  currentStage: varchar("current_stage", { length: 255 }),
  config: json("config").notNull(), // AssessmentConfig
  qualityRunId: bigint("quality_run_id", { mode: "number", unsigned: true }),
  codeRunId: bigint("code_run_id", { mode: "number", unsigned: true }),
  perfRunId: bigint("perf_run_id", { mode: "number", unsigned: true }),
  capacityRunId: bigint("capacity_run_id", { mode: "number", unsigned: true }),
  longctxRunId: bigint("longctx_run_id", { mode: "number", unsigned: true }),
  toolcallRunId: bigint("toolcall_run_id", { mode: "number", unsigned: true }),
  stabilityRunId: bigint("stability_run_id", { mode: "number", unsigned: true }),
  conclusion: json("conclusion"), // Conclusion
  capabilities: json("capabilities"), // ModelCapabilities
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  finishedAt: timestamp("finished_at"),
});
