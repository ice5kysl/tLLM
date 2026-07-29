import type { EndpointConfig, ModelCapabilities } from "@contracts/types";

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/+$/, "")}${path}`;
}

const baseUrlOf = (cfg: EndpointConfig) =>
  cfg.baseUrl.replace(/\/+$/, "").replace(/\/v1\/?$/, "");

/** 解析 prometheus metrics 文本为 {metric{labels}: value} */
function parseMetrics(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{[^}]*\})?\s+(.+)$/);
    if (m) out[m[1] + (m[2] ?? "")] = m[3];
  }
  return out;
}

async function chatOnce(
  cfg: EndpointConfig,
  body: Record<string, unknown>,
  timeoutMs = 30000,
): Promise<any> {
  const res = await fetch(joinUrl(cfg.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

/** 自动探测部署的模型能力画像 */
export async function probeCapabilities(
  cfg: EndpointConfig,
): Promise<ModelCapabilities> {
  const now = new Date().toISOString();
  const base: ModelCapabilities = {
    modelId: cfg.model,
    maxModelLen: null,
    serverType: "OpenAI 兼容接口",
    serverVersion: null,
    supportsThinking: false,
    thinkingToggleable: false,
    supportsToolCall: false,
    supportsStreaming: false,
    quantization: "未检测到（推理服务未暴露）",
    gpuMemoryUtilization: null,
    prefixCaching: null,
    kvCacheBlocks: null,
    kvCacheTokens: null,
    notes: [],
    probedAt: now,
  };

  const headers = { Authorization: `Bearer ${cfg.apiKey}` };

  // ---- /models ----
  try {
    const res = await fetch(joinUrl(cfg.baseUrl, "/models"), {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const d = (await res.json()) as { data?: { id: string; max_model_len?: number }[] };
      const m = d.data?.find((x) => x.id === cfg.model) ?? d.data?.[0];
      if (m) {
        base.modelId = m.id;
        base.maxModelLen = m.max_model_len ?? null;
      }
    }
  } catch {
    base.notes.push("无法访问 /models 接口");
  }

  // ---- /version ----
  try {
    const res = await fetch(joinUrl(baseUrlOf(cfg), "/version"), {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const d = (await res.json()) as { version?: string };
      if (d.version) {
        base.serverVersion = `vLLM ${d.version}`;
        base.serverType = "vLLM";
      }
    }
  } catch {
    /* ignore */
  }

  // ---- /metrics ----
  try {
    const res = await fetch(joinUrl(baseUrlOf(cfg), "/metrics"), {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const text = await res.text();
      const parsed = parseMetrics(text);
      const cacheInfoKey = Object.keys(parsed).find((k) =>
        k.startsWith("vllm:cache_config_info"),
      );
      if (cacheInfoKey) {
        const labels = cacheInfoKey.match(/\{([^}]*)\}/)?.[1] ?? "";
        const get = (name: string) =>
          labels.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? null;
        const gpuUtil = get("gpu_memory_utilization");
        if (gpuUtil && gpuUtil !== "None")
          base.gpuMemoryUtilization = Math.round(parseFloat(gpuUtil) * 100);
        const prefix = get("enable_prefix_caching");
        if (prefix) base.prefixCaching = prefix === "True";
        const blocks = get("num_gpu_blocks");
        const blockSize = get("block_size");
        if (blocks && blocks !== "None") {
          base.kvCacheBlocks = parseInt(blocks, 10);
          if (blockSize && blockSize !== "None")
            base.kvCacheTokens = base.kvCacheBlocks * parseInt(blockSize, 10);
        }
      }
    }
  } catch {
    /* ignore */
  }

  // ---- 流式支持 ----
  try {
    const res = await fetch(joinUrl(cfg.baseUrl, "/chat/completions"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: "user", content: "hi" }],
        max_tokens: 4,
        stream: true,
      }),
      signal: AbortSignal.timeout(20000),
    });
    base.supportsStreaming = res.ok && (res.headers.get("content-type") ?? "").includes("text/event-stream");
    await res.body?.cancel().catch(() => {});
  } catch {
    base.supportsStreaming = false;
  }

  // ---- thinking 支持 & 可控 ----
  try {
    const d1 = await chatOnce(cfg, {
      model: cfg.model,
      messages: [{ role: "user", content: "1+1=? 只回答数字" }],
      max_tokens: 400,
    });
    const msg1 = d1?.choices?.[0]?.message;
    base.supportsThinking =
      typeof msg1?.reasoning === "string" && msg1.reasoning.length > 0;
    if (base.supportsThinking) {
      const d2 = await chatOnce(cfg, {
        model: cfg.model,
        messages: [{ role: "user", content: "1+1=? 只回答数字" }],
        max_tokens: 400,
        chat_template_kwargs: { enable_thinking: false },
      });
      const msg2 = d2?.choices?.[0]?.message;
      base.thinkingToggleable =
        !msg2?.reasoning && typeof msg2?.content === "string" && msg2.content.length > 0;
    }
  } catch {
    base.notes.push("思考能力探测超时");
  }

  // ---- tool calling ----
  try {
    const d = await chatOnce(
      cfg,
      {
        model: cfg.model,
        messages: [{ role: "user", content: "北京现在天气怎么样？" }],
        tools: [
          {
            type: "function",
            function: {
              name: "get_weather",
              description: "查询指定城市的天气",
              parameters: {
                type: "object",
                properties: { city: { type: "string", description: "城市名" } },
                required: ["city"],
              },
            },
          },
        ],
        tool_choice: "auto",
        max_tokens: 1500,
      },
      60000,
    );
    const msg = d?.choices?.[0]?.message;
    base.supportsToolCall =
      Array.isArray(msg?.tool_calls) && msg.tool_calls.length > 0;
  } catch {
    base.notes.push("工具调用探测超时");
  }

  if (!base.supportsThinking)
    base.notes.push("未检测到独立推理（thinking）输出，或为非推理模型");
  return base;
}
