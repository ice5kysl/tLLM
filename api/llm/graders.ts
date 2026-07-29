import type { Grader, GradeResult } from "@contracts/types";

/** 从文本中提取所有数字（支持千分位、小数、科学计数法） */
function extractNumbers(text: string): number[] {
  const matches = text.match(/-?\d[\d,]*\.?\d*(?:[eE][+-]?\d+)?/g) ?? [];
  return matches
    .map((m) => parseFloat(m.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n));
}

function normalize(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

function gradeSingle(grader: Grader, answer: string): GradeResult {
  switch (grader.type) {
    case "number": {
      const nums = extractNumbers(answer);
      const hit = nums.some((n) => Math.abs(n - grader.expected) < 1e-6);
      return {
        passed: hit,
        detail: hit
          ? `答案中包含期望值 ${grader.expected}`
          : `期望数字 ${grader.expected}，实际提取到 [${nums.join(", ") || "无"}]`,
      };
    }
    case "contains": {
      const alts = grader.expected.split("|").map((s) => s.trim());
      const hit = alts.find((a) => normalize(answer).includes(normalize(a)));
      return {
        passed: !!hit,
        detail: hit ? `命中关键词「${hit}」` : `未命中任何期望关键词（${alts.join(" / ")}）`,
      };
    }
    case "regex": {
      let passed = false;
      try {
        passed = new RegExp(grader.pattern, "i").test(answer);
      } catch {
        passed = false;
      }
      return {
        passed,
        detail: passed ? `匹配正则 /${grader.pattern}/` : `未匹配正则 /${grader.pattern}/`,
      };
    }
    case "json": {
      // 从回答中找出第一个 JSON 对象并解析
      const m = answer.match(/\{[\s\S]*\}/);
      if (!m) return { passed: false, detail: "回答中未找到 JSON 对象" };
      try {
        const obj = JSON.parse(m[0]);
        const ok = Object.entries(grader.expect).every(
          ([k, v]) => JSON.stringify(obj[k]) === JSON.stringify(v),
        );
        return {
          passed: ok,
          detail: ok
            ? "JSON 字段校验通过"
            : `JSON 字段不符：期望 ${JSON.stringify(grader.expect)}，实际 ${JSON.stringify(obj)}`,
        };
      } catch {
        return { passed: false, detail: "JSON 解析失败" };
      }
    }
    case "charCount": {
      const len = answer.replace(/\s+/g, "").length;
      return {
        passed: len <= grader.max,
        detail: `回答长度 ${len} 字（限制 ≤ ${grader.max} 字）`,
      };
    }
    case "allOf": {
      const results = grader.graders.map((g) => gradeSingle(g, answer));
      const passed = results.every((r) => r.passed);
      return {
        passed,
        detail: results.map((r) => r.detail).join("；"),
      };
    }
  }
}

export function grade(grader: Grader, answer: string): GradeResult {
  if (!answer.trim()) {
    return { passed: false, detail: "模型未给出最终回答（可能仅输出了推理过程）" };
  }
  return gradeSingle(grader, answer);
}
