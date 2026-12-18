import { extract } from "../core/extract.js";
import { MODELS } from "../core/providers.js";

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
  $("liveWrap").open = true;
  $("metrics").textContent = "";
  $("run").disabled = true;
  $("stop").hidden = false;
  controller = new AbortController();

  try {
    const r = await extract({
      model,
      apiKey,
      pageText,
      url: tab.url,
      signal: controller.signal,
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
    setStatus("Done. The reply passed schema and quote checks.");
    $("liveWrap").open = false;
    render(r.data, tab.id);
  } catch (e) {
    setStatus(e.name === "AbortError" || controller.signal.aborted ? "Stopped." : `Error: ${e.message}`, true);
  } finally {
    $("run").disabled = false;
    $("stop").hidden = true;
  }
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
    ["Intro offer", v.intro_period_days ? `${money(v.intro_price)}${per} for ${v.intro_period_days} days` : "none"],
    ["Then", v.regular_price === null ? "not stated" : `${money(v.regular_price)}${per}`],
    ["Renews automatically", v.auto_renews ? "yes" : "no"],
    ["First-year cost", money(v.first_year_cost)],
    ["Cancel by", c.method.replace("_", " ") + (c.notice_days ? `, ${c.notice_days} days before renewal` : "")],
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
          li.onclick = () =>
            chrome.scripting.executeScript({
              target: { tabId },
              args: [f.quote],
              func: (q) => {
                window.getSelection()?.removeAllRanges();
                window.find(q.slice(0, 120), false, false, true);
              },
            });
          return li;
        })
      : [el("li", "None found.")]),
  );
  $("result").hidden = false;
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
