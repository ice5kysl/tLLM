import type { QualityCase } from "./types";

/**
 * 内置质量测评基准集：6 大维度共 16 题。
 * 每题配有规则评分器，可对模型最终输出自动判分。
 */
export const QUALITY_SUITE: QualityCase[] = [
  // ---------------- 数学推理 ----------------
  {
    id: "math-1",
    category: "math",
    categoryLabel: "数学推理",
    difficulty: "简单",
    prompt: "计算 17 × 24 的结果。请只回答最终数字，不要输出其他内容。",
    expectedDesc: "408",
    grader: { type: "number", expected: 408 },
  },
  {
    id: "math-2",
    category: "math",
    categoryLabel: "数学推理",
    difficulty: "中等",
    prompt:
      "一个数加上它自身的两倍等于 27，这个数是多少？请只回答最终数字，不要输出其他内容。",
    expectedDesc: "9",
    grader: { type: "number", expected: 9 },
  },
  {
    id: "math-3",
    category: "math",
    categoryLabel: "数学推理",
    difficulty: "简单",
    prompt:
      "观察数列 3, 6, 12, 24, ... 的规律，下一个数是多少？请只回答最终数字，不要输出其他内容。",
    expectedDesc: "48",
    grader: { type: "number", expected: 48 },
  },
  // ---------------- 逻辑推理 ----------------
  {
    id: "logic-1",
    category: "logic",
    categoryLabel: "逻辑推理",
    difficulty: "简单",
    prompt:
      "如果所有的猫都是动物，且 Tom 是一只猫，那么 Tom 是动物吗？请只回答「是」或「否」。",
    expectedDesc: "是",
    grader: { type: "regex", pattern: "^\\s*是" },
  },
  {
    id: "logic-2",
    category: "logic",
    categoryLabel: "逻辑推理",
    difficulty: "困难",
    prompt:
      "三个人三天喝三桶水，照此计算，九个人九天喝多少桶水？请只回答最终数字（单位：桶），不要输出其他内容。",
    expectedDesc: "27",
    grader: { type: "number", expected: 27 },
  },
  {
    id: "logic-3",
    category: "logic",
    categoryLabel: "逻辑推理",
    difficulty: "中等",
    prompt:
      "小明比小红高，小红比小刚高。请问这三个人中谁最矮？请只回答名字，不要输出其他内容。",
    expectedDesc: "小刚",
    grader: { type: "contains", expected: "小刚" },
  },
  // ---------------- 常识知识 ----------------
  {
    id: "knowledge-1",
    category: "knowledge",
    categoryLabel: "常识知识",
    difficulty: "简单",
    prompt: "《红楼梦》的作者是谁？请只回答姓名，不要输出其他内容。",
    expectedDesc: "曹雪芹",
    grader: { type: "contains", expected: "曹雪芹" },
  },
  {
    id: "knowledge-2",
    category: "knowledge",
    categoryLabel: "常识知识",
    difficulty: "简单",
    prompt: "水的化学式是什么？请只回答化学式，不要输出其他内容。",
    expectedDesc: "H2O",
    grader: { type: "regex", pattern: "H\\s*[₂2]\\s*O" },
  },
  {
    id: "knowledge-3",
    category: "knowledge",
    categoryLabel: "常识知识",
    difficulty: "简单",
    prompt: "地球上面积最大的海洋是哪个？请只回答名称，不要输出其他内容。",
    expectedDesc: "太平洋",
    grader: { type: "contains", expected: "太平洋" },
  },
  // ---------------- 代码能力 ----------------
  {
    id: "code-1",
    category: "code",
    categoryLabel: "代码能力",
    difficulty: "中等",
    prompt:
      "请用 Python 编写一个函数 fib(n)，计算斐波那契数列的第 n 项。请只输出代码，不要输出解释。",
    expectedDesc: "包含 def 定义的函数，且有 return 返回语句",
    grader: {
      type: "allOf",
      graders: [
        { type: "regex", pattern: "def\\s+\\w+\\s*\\(" },
        { type: "regex", pattern: "return" },
      ],
    },
  },
  {
    id: "code-2",
    category: "code",
    categoryLabel: "代码能力",
    difficulty: "中等",
    prompt:
      "在 Python 中，使用切片操作将列表 [1, 2, 3] 反转的表达式是什么？请只回答表达式本身，不要输出其他内容。",
    expectedDesc: "[::-1]",
    grader: { type: "contains", expected: "[::-1]" },
  },
  // ---------------- 指令遵循 ----------------
  {
    id: "instruction-1",
    category: "instruction",
    categoryLabel: "指令遵循",
    difficulty: "简单",
    prompt:
      "把英文「hello world」转换成全大写形式。请只回答转换后的结果，不要输出其他任何内容。",
    expectedDesc: "HELLO WORLD",
    grader: { type: "regex", pattern: "HELLO\\s+WORLD" },
  },
  {
    id: "instruction-2",
    category: "instruction",
    categoryLabel: "指令遵循",
    difficulty: "中等",
    prompt:
      '请只输出一个 JSON 对象，包含字段 "ok" 且其值为布尔值 true。不要输出任何其他文字或解释。',
    expectedDesc: '{"ok": true}',
    grader: { type: "json", expect: { ok: true } },
  },
  {
    id: "instruction-3",
    category: "instruction",
    categoryLabel: "指令遵循",
    difficulty: "中等",
    prompt: "请用不超过 10 个字回答：中国的首都是哪里？",
    expectedDesc: "北京（不超过 10 字）",
    grader: {
      type: "allOf",
      graders: [
        { type: "contains", expected: "北京" },
        { type: "charCount", max: 10 },
      ],
    },
  },
  // ---------------- 中文理解 ----------------
  {
    id: "chinese-1",
    category: "chinese",
    categoryLabel: "中文理解",
    difficulty: "中等",
    prompt: "成语「画蛇添足」通常用来比喻什么？请用一句话简要回答。",
    expectedDesc: "比喻做多余的事，反而坏事",
    grader: { type: "contains", expected: "多余|多此一举|弄巧成拙" },
  },
  {
    id: "chinese-2",
    category: "chinese",
    categoryLabel: "中文理解",
    difficulty: "中等",
    prompt: "「亡羊补牢，犹未迟也」这句话告诉我们什么道理？请用一句话简要回答。",
    expectedDesc: "出了问题后及时补救，还为时不晚",
    grader: { type: "contains", expected: "补救|来得及|为时不晚|犹未迟" },
  },
];

export const QUALITY_CATEGORIES = [
  { key: "math", label: "数学推理" },
  { key: "logic", label: "逻辑推理" },
  { key: "knowledge", label: "常识知识" },
  { key: "code", label: "代码能力" },
  { key: "instruction", label: "指令遵循" },
  { key: "chinese", label: "中文理解" },
];
