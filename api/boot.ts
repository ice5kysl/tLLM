import "dotenv/config";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { markInterruptedRuns } from "./llm/runner";
import { markInterruptedReports, resumeStaleAssessments, startWatchdog } from "./llm/assessment";

// 冷启动自愈顺序：先看门狗认领续跑（把可恢复的任务装入内存），再做僵尸清理。
// 顺序不能反——若先清理，仍在跑/可续跑的任务会被误标为"服务重启，测评被中断"。
void (async () => {
  await resumeStaleAssessments().catch(() => {});
  await markInterruptedRuns();
  await markInterruptedReports();
})();
// 看门狗：进程存活期间每 30s 续跑中断的报告/任务（进程重启/分片后自愈）
startWatchdog();

const app = new Hono<{ Bindings: HttpBindings }>();

app.use(bodyLimit({ maxSize: 50 * 1024 * 1024 }));
app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});
app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}
