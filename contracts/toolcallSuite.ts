/** 工具调用专项测评题库：测模型按 JSON Schema 生成结构化工具调用的准确率 */

export interface ToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolCallCase {
  id: string;
  category: string; // single / multi / nested / select
  categoryLabel: string;
  prompt: string;
  tools: ToolDef[];
  // 期望：调用的函数名 + 关键参数校验
  expect: {
    functionName: string;
    mustHaveArgs?: string[]; // 必须出现的参数名
    argEquals?: Record<string, unknown>; // 参数值需等于（字符串忽略大小写/空白）
    argContains?: Record<string, string>; // 参数值需包含
    argType?: Record<string, "string" | "number" | "boolean" | "object" | "array">;
  };
}

const weatherTool: ToolDef = {
  type: "function",
  function: {
    name: "get_weather",
    description: "查询指定城市当前天气",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string", description: "城市名称" },
        unit: { type: "string", enum: ["celsius", "fahrenheit"], description: "温度单位" },
      },
      required: ["city"],
    },
  },
};

const searchTool: ToolDef = {
  type: "function",
  function: {
    name: "web_search",
    description: "在互联网上搜索信息",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" },
        limit: { type: "number", description: "返回结果条数" },
      },
      required: ["query"],
    },
  },
};

const bookTool: ToolDef = {
  type: "function",
  function: {
    name: "book_flight",
    description: "预订机票",
    parameters: {
      type: "object",
      properties: {
        from: { type: "string", description: "出发城市" },
        to: { type: "string", description: "到达城市" },
        date: { type: "string", description: "出发日期，格式 YYYY-MM-DD" },
        passengers: { type: "number", description: "乘客人数" },
      },
      required: ["from", "to", "date"],
    },
  },
};

const calcTool: ToolDef = {
  type: "function",
  function: {
    name: "calculate",
    description: "执行数学计算",
    parameters: {
      type: "object",
      properties: {
        expression: { type: "string", description: "要计算的数学表达式" },
      },
      required: ["expression"],
    },
  },
};

const createUserTool: ToolDef = {
  type: "function",
  function: {
    name: "create_user",
    description: "在系统中创建新用户",
    parameters: {
      type: "object",
      properties: {
        username: { type: "string", description: "用户名" },
        profile: {
          type: "object",
          description: "用户资料",
          properties: {
            age: { type: "number", description: "年龄" },
            city: { type: "string", description: "所在城市" },
            vip: { type: "boolean", description: "是否会员" },
          },
          required: ["age", "city"],
        },
        tags: { type: "array", items: { type: "string" }, description: "用户标签列表" },
      },
      required: ["username", "profile"],
    },
  },
};

export const TOOLCALL_SUITE: ToolCallCase[] = [
  {
    id: "tc-single-1",
    category: "single",
    categoryLabel: "单工具调用",
    prompt: "帮我查一下上海现在的天气。",
    tools: [weatherTool, searchTool],
    expect: { functionName: "get_weather", mustHaveArgs: ["city"], argContains: { city: "上海" } },
  },
  {
    id: "tc-single-2",
    category: "single",
    categoryLabel: "单工具调用",
    prompt: "帮我算一下 128 乘以 46 等于多少。",
    tools: [weatherTool, calcTool],
    expect: { functionName: "calculate", mustHaveArgs: ["expression"], argContains: { expression: "128" } },
  },
  {
    id: "tc-multi-1",
    category: "multi",
    categoryLabel: "多工具选择",
    prompt: "帮我订一张明天从北京到广州的机票，2 个人。",
    tools: [weatherTool, searchTool, bookTool, calcTool],
    expect: {
      functionName: "book_flight",
      mustHaveArgs: ["from", "to", "date"],
      argContains: { from: "北京", to: "广州" },
      argType: { passengers: "number" },
    },
  },
  {
    id: "tc-multi-2",
    category: "multi",
    categoryLabel: "多工具选择",
    prompt: "帮我搜一下最近的人工智能行业新闻。",
    tools: [weatherTool, searchTool, bookTool],
    expect: { functionName: "web_search", mustHaveArgs: ["query"] },
  },
  {
    id: "tc-nested-1",
    category: "nested",
    categoryLabel: "嵌套参数",
    prompt: "帮我创建一个用户，用户名是 zhangsan，30 岁，住在杭州，是会员，标签加上「新用户」和「技术」。",
    tools: [createUserTool],
    expect: {
      functionName: "create_user",
      mustHaveArgs: ["username", "profile"],
      argEquals: { username: "zhangsan" },
      argType: { profile: "object", tags: "array" },
    },
  },
  {
    id: "tc-nested-2",
    category: "nested",
    categoryLabel: "嵌套参数",
    prompt: "创建用户 lisi，25 岁，在北京，不是会员。",
    tools: [createUserTool],
    expect: {
      functionName: "create_user",
      mustHaveArgs: ["username", "profile"],
      argEquals: { username: "lisi" },
      argType: { profile: "object" },
    },
  },
];

export const TOOLCALL_CATEGORIES = [
  { key: "single", label: "单工具调用" },
  { key: "multi", label: "多工具选择" },
  { key: "nested", label: "嵌套参数" },
];

export interface ToolCallGrade {
  passed: boolean;
  detail: string;
}

/** 校验一次工具调用是否符合期望 */
export function gradeToolCall(toolCalls: any[], expect: ToolCallCase["expect"]): ToolCallGrade {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
    return { passed: false, detail: "模型未生成工具调用" };
  }
  const call = toolCalls[0];
  const fnName = call?.function?.name ?? call?.name;
  if (fnName !== expect.functionName) {
    return { passed: false, detail: `期望调用 ${expect.functionName}，实际调用 ${fnName ?? "未知"}` };
  }
  let args: Record<string, unknown> = {};
  try {
    const raw = call?.function?.arguments ?? call?.arguments ?? "{}";
    args = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return { passed: false, detail: "工具调用参数 JSON 解析失败" };
  }
  const normV = (v: unknown) => String(v).replace(/\s+/g, "").toLowerCase();

  for (const k of expect.mustHaveArgs ?? []) {
    if (!(k in args)) return { passed: false, detail: `缺少必需参数「${k}」` };
  }
  for (const [k, v] of Object.entries(expect.argEquals ?? {})) {
    if (normV(args[k]) !== normV(v))
      return { passed: false, detail: `参数「${k}」期望=${JSON.stringify(v)}，实际=${JSON.stringify(args[k])}` };
  }
  for (const [k, v] of Object.entries(expect.argContains ?? {})) {
    if (!normV(args[k]).includes(normV(v)))
      return { passed: false, detail: `参数「${k}」未包含「${v}」，实际=${JSON.stringify(args[k])}` };
  }
  for (const [k, t] of Object.entries(expect.argType ?? {})) {
    const actual = Array.isArray(args[k]) ? "array" : typeof args[k];
    if (actual !== t) return { passed: false, detail: `参数「${k}」类型期望 ${t}，实际 ${actual}` };
  }
  return { passed: true, detail: `正确调用 ${fnName}，参数校验通过` };
}
