import type {
  ChatMetrics,
  ConnectionTestResult,
  EndpointConfig,
} from "@contracts/types";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

function joinUrl(baseUrl: string, path: string) {
  return `${baseUrl.replace(/\/+$/, "")}${path}`;
}

/** 测试端点连通性，返回模型列表与延迟 */
export async function testConnection(
  cfg: EndpointConfig,
): Promise<ConnectionTestResult> {
  const started = performance.now();
  try {
    const res = await fetch(joinUrl(cfg.baseUrl, "/models"), {
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      signal: AbortSignal.timeout(20000),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      return {
        ok: false,
        latencyMs,
        models: [],
        maxModelLen: null,
        error: `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`,
      };
    }
    const data = (await res.json()) as {
      data?: { id: string; max_model_len?: number }[];
    };
    const models = (data.data ?? []).map((m) => m.id);
    const maxModelLen = data.data?.[0]?.max_model_len ?? null;
    return { ok: true, latencyMs, models, maxModelLen, error: null };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      models: [],
      maxModelLen: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * 流式调用 chat/completions，采集 TTFT、总耗时、token 用量等指标。
 * 兼容 vLLM 推理模型（delta.reasoning 独立推理通道）。
 */
export async function chatStream(
  cfg: EndpointConfig,
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<ChatMetrics> {
  const { maxTokens = 2048, temperature = 0.6, timeoutMs = 300_000 } = opts;
  const started = performance.now();
  let ttftMs: number | null = null;

  const res = await fetch(joinUrl(cfg.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 500)}`);
  }
  if (!res.body) throw new Error("响应无内容流");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let reasoning = "";
  let finishReason: string | null = null;
  let promptTokens = 0;
  let completionTokens = 0;
  let reasoningTokens: number | null = null;

  const markFirstToken = () => {
    if (ttftMs === null) ttftMs = performance.now() - started;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") continue;
      let chunk: any;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      const delta = chunk?.choices?.[0]?.delta;
      if (delta) {
        if (typeof delta.reasoning === "string" && delta.reasoning) {
          markFirstToken();
          reasoning += delta.reasoning;
        }
        if (typeof delta.content === "string" && delta.content) {
          markFirstToken();
          content += delta.content;
        }
        // 部分实现对 reasoning_content 字段的兼容
        if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
          markFirstToken();
          reasoning += delta.reasoning_content;
        }
      }
      const fr = chunk?.choices?.[0]?.finish_reason;
      if (fr) finishReason = fr;
      if (chunk?.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens;
        completionTokens = chunk.usage.completion_tokens ?? completionTokens;
        reasoningTokens =
          chunk.usage.completion_tokens_details?.reasoning_tokens ?? null;
      }
    }
  }

  const totalMs = performance.now() - started;
  const decodeMs = ttftMs === null ? null : totalMs - ttftMs;
  const decodeTps =
    decodeMs && decodeMs > 0 && completionTokens > 0
      ? completionTokens / (decodeMs / 1000)
      : null;

  return {
    content: content.trim(),
    reasoning: reasoning.trim(),
    ttftMs: ttftMs === null ? null : Math.round(ttftMs),
    totalMs: Math.round(totalMs),
    promptTokens,
    completionTokens,
    reasoningTokens,
    decodeTps: decodeTps === null ? null : Math.round(decodeTps * 10) / 10,
    finishReason,
  };
}
