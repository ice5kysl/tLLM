import { spawn } from "child_process";
import { mkdtempSync, writeFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";

export interface ExecResult {
  passed: boolean;
  detail: string;
  output: string;
}

/** 从模型回答中提取 Python 代码（优先取最后一个代码块） */
export function extractPythonCode(answer: string): string {
  const blocks = [...answer.matchAll(/```(?:python|py)?\s*\n([\s\S]*?)```/g)];
  if (blocks.length > 0) return blocks[blocks.length - 1][1].trim();
  return answer.trim();
}

function lastMeaningfulLine(s: string): string {
  const lines = s.trim().split("\n").filter((l) => l.trim());
  return lines.slice(-3).join(" | ").slice(0, 300) || "未知错误";
}

/**
 * 在隔离临时目录中执行生成的代码 + 断言测试，10 秒超时。
 * 通过条件：进程正常退出且打印了通过标记。
 */
export async function runPythonTests(
  code: string,
  tests: string,
  timeoutMs = 10_000,
): Promise<ExecResult> {
  const dir = mkdtempSync(path.join(tmpdir(), "llm-eval-"));
  const file = path.join(dir, "main.py");
  const harness = `${code}\n\n# ---- auto tests ----\n${tests}\nprint("__ALL_TESTS_PASSED__")\n`;
  const cleanup = () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };

  try {
    writeFileSync(file, harness);
  } catch (e) {
    cleanup();
    return { passed: false, detail: `写入临时文件失败：${e}`, output: "" };
  }

  return new Promise((resolve) => {
    let proc;
    try {
      proc = spawn("python3", [file], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
        timeout: timeoutMs,
      });
    } catch (e) {
      cleanup();
      resolve({
        passed: false,
        detail: `执行环境不可用（未找到 python3）：${e instanceof Error ? e.message : e}`,
        output: "",
      });
      return;
    }

    let out = "";
    let err = "";
    proc.stdout.on("data", (d) => {
      out += d.toString();
    });
    proc.stderr.on("data", (d) => {
      err += d.toString();
    });
    proc.on("error", (e) => {
      cleanup();
      resolve({
        passed: false,
        detail: `执行环境不可用（未找到 python3）：${e.message}`,
        output: "",
      });
    });
    proc.on("close", (exitCode, signal) => {
      cleanup();
      const output = (out + err).trim().slice(0, 2000);
      if (signal === "SIGTERM") {
        resolve({ passed: false, detail: "执行超时（10 秒）", output });
        return;
      }
      if (exitCode === 0 && out.includes("__ALL_TESTS_PASSED__")) {
        resolve({ passed: true, detail: "全部断言测试通过", output });
        return;
      }
      resolve({
        passed: false,
        detail: err.trim()
          ? `执行报错：${lastMeaningfulLine(err)}`
          : "程序未执行到测试通过标记",
        output,
      });
    });
  });
}
