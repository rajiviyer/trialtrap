import { extract } from "../core/extract.js";
import { MODELS, stream } from "../core/providers.js";

const MAX_CHARS = 60000;
const $ = (id) => document.getElementById(id);
let controller = null;

// --- settings -------------------------------------------------------------
for (const [id, m] of Object.entries(MODELS)) $("model").add(new Option(m.label, id));
chrome.storage.local.get(["keyAnthropic", "keyGoogle", "keyOpenAI", "model"]).then((s) => {
  $("key-anthropic").value = s.keyAnthropic ?? "";
  $("key-google").value = s.keyGoogle ?? "";
  $("key-openai").value = s.keyOpenAI ?? "";
  if (s.model && MODELS[s.model]) $("model").value = s.model;
  if (!s.keyAnthropic && !s.keyGoogle && !s.keyOpenAI) $("settings").open = true;
});
$("save").onclick = async () => {
  await chrome.storage.local.set({ keyAnthropic: $("key-anthropic").value.trim(), keyGoogle: $("key-google").value.trim(), keyOpenAI: $("key-openai").value.trim() });
  setStatus("Keys saved.");
};
$("model").onchange = () => chrome.storage.local.set({ model: $("model").value });

// --- run ------------------------------------------------------------------
$("stop").onclick = () => controller?.abort();
$("run").onclick = run;

async function run() {
  const model = $("model").value;
  const keys = await chrome.storage.local.get(["keyAnthropic", "keyGoogle", "keyOpenAI"]);
  const provider = MODELS[model].provider;
  const apiKey = { anthropic: keys.keyAnthropic, google: keys.keyGoogle, openai: keys.keyOpenAI }[provider];
  if (!apiKey) {
    $("settings").open = true;
    return setStatus(`Add your ${{ anthropic: "Anthropic", google: "Google", openai: "OpenAI" }[provider]} API key first.`, true);
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let page;
  try {
    [{ result: page }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => document.body?.innerText ?? "",
    });
  } catch (e) {
    return setStatus(`Can't read this tab (${e.message}). Browser pages like chrome:// are off-limits.`, true);
  }
  if (!page.trim()) return setStatus("This page has no text to read.", true);
  const trimmed = page.length > MAX_CHARS;
  const pageText = trimmed ? page.slice(0, MAX_CHARS) : page;

  $("result").hidden = true;
  $("live").textContent = "";
  $("liveWrap").hidden = false;
  $("liveWrap").open = true;
  $("metrics").textContent = "";
  $("run").disabled = true;
  $("stop").hidden = false;
  controller = new AbortController();

  // Demo mode exists only in the showcase build (TRIALTRAP_DEMO=1); __DEMO__ is false
  // in the normal build, so esbuild drops this branch and demoStream() from dist/.
  const streamFn = __DEMO__ ? await demoStream() : stream;

  try {
    const r = await extract({
      model,
      apiKey,
      pageText,
      url: pageAddress(tab.url),
      signal: controller.signal,
      streamFn,
      onEvent: (e) => {
        if (e.type === "attempt") {
          setStatus(e.n === 1 ? "Reading the fine print…" : "Reply failed validation. Retrying once with the errors…");
          if (e.n > 1) $("live").textContent += "\n\n--- retry ---\n";
        } else if (e.type === "token") {
          $("live").textContent += e.text;
          $("live").scrollTop = $("live").scrollHeight;
        } else if (e.type === "invalid") {
          $("live").textContent += `\n\n[validation failed]\n- ${e.errors.join("\n- ")}`;
        }
      },
    });
    const m = r.attempts.length > 1 ? `${r.attempts.length} attempts` : "1 attempt";
    $("metrics").textContent =
      `${MODELS[model].label} · ${m} · first token ${(r.ttftMs / 1000).toFixed(1)}s · total ${(r.latencyMs / 1000).toFixed(1)}s · ` +
      `${r.usage.input}+${r.usage.output} tokens · $${r.costUSD.toFixed(5)}` + (trimmed ? ` · page trimmed to ${MAX_CHARS.toLocaleString()} chars` : "");
    if (!r.ok) {
      return setStatus(`Still invalid after a retry: ${r.attempts.at(-1).errors.join("; ")}`, true);
    }
    setStatus(
      (r.attempts.length > 1 ? "Fixed on retry. The reply now passes every check." : "Done. The reply passed schema and quote checks.") +
        (trimmed ? ` Warning: this page is long, and only its first ${MAX_CHARS.toLocaleString()} characters were read.` : "") +
        r.warnings.map((w) => ` Check: ${w}`).join(""),
      trimmed || r.warnings.length > 0,
    );
    $("liveWrap").open = r.attempts.length > 1; // keep the evidence visible when a retry happened
    render(r.data, tab.id);
  } catch (e) {
    setStatus(e.name === "AbortError" || controller.signal.aborted ? "Stopped." : `Error: ${e.message}`, true);
  } finally {
    $("run").disabled = false;
    $("stop").hidden = true;
  }
}

// Only the origin and path go to the model: query strings and fragments can hold personal data.
function pageAddress(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return "";
  }
}

// The recorder turns this on for one run: the first reply is replaced by one with a
// made-up quote, so the video can show validation catching it and the real retry fixing it.
async function demoStream() {
  const { demoTamper } = await chrome.storage.local.get("demoTamper");
  if (!demoTamper) return stream;
  await chrome.storage.local.remove("demoTamper");
  let calls = 0;
  return async function* (opts) {
    if (calls++ === 0) return yield* tampered();
    await new Promise((r) => setTimeout(r, 4000)); // let viewers read the error
    return yield* stream(opts);
  };
}

async function* tampered() {
  const fake = {
    is_recurring: true, auto_renews: true, currency: "USD", intro_price: 0, intro_period_days: 7,
    regular_price: 13.99, billing_interval: "month", first_year_cost: 165.15,
    cancellation: { method: "online", notice_days: null, fee: 0 },
    red_flags: [
      { issue: "Free trial turns into a paid plan automatically", severity: "medium", quote: "After 7 days, your membership automatically continues and you will be charged $13.99 per month until you cancel." },
      { issue: "Hidden annual price increase", severity: "high", quote: "Prices increase by 20% after your first year." },
    ],
    risk_score: 6, summary: "Free for a week, then $13.99 a month, rising after a year.",
  };
  const text = JSON.stringify(fake, null, 1);
  for (let i = 0; i < text.length; i += 5) {
    await new Promise((r) => setTimeout(r, 22));
    yield text.slice(i, i + 5);
  }
  return { input: 0, output: 0, truncated: false };
}

// --- render ---------------------------------------------------------------
function render(v, tabId) {
  const s = v.risk_score;
  $("score").style.background = s >= 7 ? "var(--bad)" : s >= 4 ? "var(--warn)" : "var(--ok)";
  $("score").innerHTML = `${s}<small>/10 risk</small>`;
  $("summary").textContent = v.summary;

  const money = (n) => (n === null ? "not stated" : `${v.currency ?? ""} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim());
  const per = v.billing_interval === "one_time" || v.billing_interval === "unknown" ? "" : ` / ${v.billing_interval}`;
  const c = v.cancellation;
  const facts = [
    ["Intro offer", !v.intro_period_days ? "none" : `${v.intro_price === 0 ? "free" : `${money(v.intro_price)}${per}`} for ${days(v.intro_period_days)}`],
    ["Then", v.regular_price === null ? "not stated" : `${money(v.regular_price)}${per}`],
    ["Renews automatically", v.auto_renews ? "yes" : "no"],
    ["First-year cost", money(v.first_year_cost)],
    ["Cancel by", c.method.replace("_", " ") + (c.notice_days ? `, ${days(c.notice_days)} before renewal` : "")],
    ["Cancellation fee", c.fee === null ? "none stated" : money(c.fee)],
  ];
  $("facts").replaceChildren(...facts.flatMap(([k, val]) => [el("dt", k), el("dd", val)]));

  $("flags").replaceChildren(
    ...(v.red_flags.length
      ? v.red_flags.map((f) => {
          const li = el("li", f.issue);
          li.className = f.severity;
          li.append(el("q", f.quote));
          li.title = "Find on page";
          li.onclick = async () => {
            const [{ result: found } = {}] = await chrome.scripting.executeScript({
              target: { tabId },
              args: [f.quote],
              func: (q) => {
                // Find the sentence, scroll to it, and paint a yellow highlight over it.
                const HL = "data-trialtrap-highlight-7f3a"; // our own attribute, so we never remove the site's elements
                document.querySelectorAll(`[${HL}]`).forEach((e) => e.remove());
                const sel = window.getSelection();
                sel.removeAllRanges();
                // Try the whole quote first. A long quote split across elements may only match a prefix,
                // so a prefix match counts only if the full quote starts right there (same normalization as validation).
                const norm = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
                const fullAt = (r) => {
                  const rest = document.createRange();
                  rest.setStart(r.startContainer, r.startOffset);
                  rest.setEnd(document.body, document.body.childNodes.length);
                  return norm(rest.toString().slice(0, q.length * 2 + 200)).startsWith(norm(q));
                };
                let range = null;
                if (window.find(q, false, false, true)) range = sel.getRangeAt(0);
                for (const t of [q.slice(0, 120), q.slice(0, 60)].filter((t) => t.length >= 8 && t !== q)) {
                  sel.removeAllRanges();
                  for (let i = 0; !range && i < 50 && window.find(t, false, false, false); i++) {
                    if (fullAt(sel.getRangeAt(0))) range = sel.getRangeAt(0);
                  }
                  if (range) break;
                }
                if (!range) return sel.removeAllRanges(), false;
                range.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
                setTimeout(() => {
                  for (const b of range.getClientRects()) {
                    const d = document.createElement("div");
                    d.setAttribute(HL, "");
                    Object.assign(d.style, {
                      position: "absolute", left: `${b.left + scrollX - 2}px`, top: `${b.top + scrollY - 1}px`,
                      width: `${b.width + 4}px`, height: `${b.height + 2}px`, background: "rgba(255, 196, 0, .45)",
                      outline: "2px solid rgba(255, 170, 0, .9)", borderRadius: "3px", pointerEvents: "none", zIndex: 2147483000,
                    });
                    document.body.append(d);
                  }
                  sel.removeAllRanges();
                }, 400);
                return true;
              },
            }).catch(() => [{ result: false }]);
            if (!found) setStatus("Couldn't find the exact location of that quote on the page. It may be split across elements, or the page has changed.", true);
          };
          return li;
        })
      : [el("li", "None found.")]),
  );
  $("result").hidden = false;
}

function days(n) {
  return n === 1 ? "1 day" : `${n} days`;
}
function el(tag, text) {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
}
function setStatus(msg, err = false) {
  $("status").textContent = msg;
  $("status").className = err ? "status err" : "status";
}
