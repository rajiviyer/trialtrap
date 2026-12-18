// Streaming clients for the two models. Each `stream()` yields text chunks as
// they arrive and returns token usage at the end, so the caller can show the
// reply live and price it afterwards.
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";

// USD per 1M tokens. Check before you publish numbers:
// Claude: https://platform.claude.com/docs/en/about-claude/pricing
// Gemini: https://aistudio.google.com/docs/pricing (paid tier, text, Dec 2026)
export const MODELS = {
  "claude-haiku-5-5": { provider: "anthropic", label: "Claude Haiku 5.5", inPerM: 0.1, outPerM: 0.5 },
  "gemini-3.8-flash": { provider: "google", label: "Gemini 3.8 Flash", inPerM: 0.75, outPerM: 3.75 },
};

export function costUSD(model, usage) {
  const m = MODELS[model];
  return (usage.input * m.inPerM + usage.output * m.outPerM) / 1e6;
}

const MAX_TOKENS = 8000;

// messages: [{role: "user"|"assistant", text}]
async function* streamAnthropic({ apiKey, model, system, messages, signal }) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const stream = client.messages.stream(
    {
      model,
      max_tokens: MAX_TOKENS,
      output_config: { effort: "low" }, // simple extraction; keeps latency down
      system,
      messages: messages.map((m) => ({ role: m.role, content: m.text })),
    },
    { signal },
  );
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") throw new Error("Model declined to answer (refusal)");
  return {
    input: final.usage.input_tokens,
    output: final.usage.output_tokens,
    truncated: final.stop_reason === "max_tokens",
  };
}

async function* streamGoogle({ apiKey, model, system, messages, signal }) {
  const ai = new GoogleGenAI({ apiKey });
  const stream = await ai.models.generateContentStream({
    model,
    contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.text }] })),
    config: {
      systemInstruction: system,
      maxOutputTokens: MAX_TOKENS,
      responseMimeType: "application/json", // JSON mode, but no schema: we validate ourselves
      thinkingConfig: { thinkingLevel: "LOW" },
      abortSignal: signal,
    },
  });
  let usage = {};
  let finish;
  for await (const chunk of stream) {
    const t = chunk.text;
    if (t) yield t;
    if (chunk.usageMetadata) usage = chunk.usageMetadata;
    finish = chunk.candidates?.[0]?.finishReason ?? finish;
  }
  return {
    input: usage.promptTokenCount ?? 0,
    // thinking tokens are billed as output
    output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
    truncated: finish === "MAX_TOKENS",
  };
}

export function stream(opts) {
  const p = MODELS[opts.model]?.provider;
  if (p === "anthropic") return streamAnthropic(opts);
  if (p === "google") return streamGoogle(opts);
  throw new Error(`Unknown model ${opts.model}`);
}
