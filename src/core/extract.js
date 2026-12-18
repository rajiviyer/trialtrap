// The heart of the assignment: stream -> parse -> validate -> retry once with
// the error message -> give up honestly.
import { Verdict, groundingErrors, groundingWarnings } from "./schema.js";
import { SYSTEM_PROMPT, userMessage, retryMessage } from "./prompt.js";
import { stream as defaultStream, costUSD } from "./providers.js";

export function parseJSON(text) {
  // Tolerate a stray ```json fence, nothing else.
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(t);
}

export function validate(text, pageText) {
  let obj;
  try {
    obj = parseJSON(text);
  } catch (e) {
    return { ok: false, jsonOk: false, errors: [`Not valid JSON: ${e.message}`] };
  }
  const r = Verdict.safeParse(obj);
  if (!r.success) {
    const errors = r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    return { ok: false, jsonOk: true, errors };
  }
  const g = groundingErrors(r.data, pageText);
  if (g.length) return { ok: false, jsonOk: true, errors: g, data: r.data };
  return { ok: true, jsonOk: true, errors: [], warnings: groundingWarnings(r.data), data: r.data };
}

/**
 * Run one extraction with at most one retry.
 * onEvent receives {type:"attempt", n} | {type:"token", text} | {type:"invalid", errors, jsonOk}.
 */
export async function extract({ model, apiKey, pageText, url, onEvent = () => {}, signal, streamFn = defaultStream }) {
  const t0 = performance.now();
  let ttftMs = null;
  const usage = { input: 0, output: 0 };
  const attempts = [];
  const messages = [{ role: "user", text: userMessage(pageText, url) }];

  for (let n = 1; n <= 2; n++) {
    onEvent({ type: "attempt", n });
    let text = "";
    const it = streamFn({ apiKey, model, system: SYSTEM_PROMPT, messages, signal });
    let step;
    while (!(step = await it.next()).done) {
      if (ttftMs === null) ttftMs = performance.now() - t0;
      text += step.value;
      onEvent({ type: "token", text: step.value });
    }
    usage.input += step.value.input;
    usage.output += step.value.output;

    const v = validate(text, pageText);
    if (step.value.truncated && !v.ok) v.errors.unshift("Reply was cut off at the token limit");
    attempts.push({ n, jsonOk: v.jsonOk, ok: v.ok, errors: v.errors });
    if (v.ok) return finish(v.data, v.warnings);

    onEvent({ type: "invalid", errors: v.errors, jsonOk: v.jsonOk });
    messages.push({ role: "assistant", text }, { role: "user", text: retryMessage(v.errors) });
  }
  return finish(null);

  function finish(data, warnings = []) {
    return {
      ok: data !== null,
      data,
      warnings,
      attempts,
      latencyMs: performance.now() - t0,
      ttftMs,
      usage,
      costUSD: costUSD(model, usage),
    };
  }
}
