// Baseline eval: every task page x every model, same code path as the extension.
// Usage: npm run eval            (keys from .env: ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY)
//        npm run eval -- --runs 3 --models claude-haiku-5-5
//        npm run eval -- --regrade   (re-score saved replies after editing expected.json; no API calls)
//        add --notes eval/notes.md to append notes about the specific run to results.md
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extract, validate } from "../src/core/extract.js";
import { MODELS } from "../src/core/providers.js";

const args = Object.fromEntries(
  process.argv.slice(2).join(" ").split("--").filter(Boolean).map((a) => { const [k, v] = a.trim().split(/\s+/); return [k, v ?? true]; }),
);
// Default: every model whose key is set.
const models = args.models ? args.models.split(",") : Object.keys(MODELS);
const runs = Number(args.runs ?? 1);
const KEYS = { anthropic: process.env.ANTHROPIC_API_KEY, google: process.env.GEMINI_API_KEY, openai: process.env.OPENAI_API_KEY };

const dir = new URL("./tasks/", import.meta.url);
const expected = JSON.parse(readFileSync(new URL("./expected.json", import.meta.url), "utf8"));
const tasks = readdirSync(dir)
  .filter((f) => f.endsWith(".txt"))
  .map((f) => ({ id: f.replace(".txt", ""), page: readFileSync(new URL(f, dir), "utf8") }));

const get = (o, path) => path.split(".").reduce((x, k) => x?.[k], o);
function grade(data, exp) {
  const misses = [];
  for (const [path, want] of Object.entries(exp)) {
    if (path === "$flagQuoteIncludes") {
      if (!data.red_flags.some((f) => f.quote.includes(want))) misses.push(`no red flag quotes "${want}"`);
      continue;
    }
    const got = get(data, path);
    const ok =
      want !== null && typeof want === "object"
        ? typeof got === "number" && got >= want.min && got <= want.max
        : typeof want === "number"
          ? typeof got === "number" && Math.abs(got - want) < 0.011
          : got === want;
    if (!ok) misses.push(`${path}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
  return misses;
}

let rows = [];
if (args.regrade !== undefined) {
  rows = JSON.parse(readFileSync(new URL("./results.json", import.meta.url), "utf8"));
  for (const r of rows) {
    if (!r.data) continue;
    // The recorded attempt results (ok, jsonFirst, validFirst, firstErrors) are history and stay as they were.
    // Only the saved final reply is re-checked against today's checks and answer key; the result goes in
    // separate fields. First replies before a retry weren't saved, so they can't be re-checked.
    // Same validate() as the extension: current schema, then grounding checks, then warnings.
    const page = tasks.find((t) => t.id === r.task).page;
    const v = validate(JSON.stringify(r.data), page);
    r.currentErrors = v.errors;
    r.warnings = v.warnings ?? [];
    // Grade only a reply that passes the current checks: grading assumes the schema's shape.
    r.misses = r.currentErrors.length
      ? r.currentErrors.map((e) => "final reply fails current checks: " + e)
      : grade(r.data, expected[r.task]);
    r.success = r.ok && r.misses.length === 0;
  }
}
for (const model of args.regrade !== undefined ? [] : models) {
  const apiKey = KEYS[MODELS[model].provider];
  if (!apiKey) {
    console.error(`Skipping ${model}: no API key in .env`);
    continue;
  }
  for (let run = 1; run <= runs; run++) {
    for (const t of tasks) {
      process.stdout.write(`${model} run ${run} ${t.id} ... `);
      let r;
      // Keep the attempt history from events, so an API error during the retry still shows that a retry ran.
      const seen = { attempts: 0, invalid: [], jsonOk: [] };
      const onEvent = (e) => {
        if (e.type === "attempt") seen.attempts = e.n;
        if (e.type === "invalid") seen.invalid.push(e.errors), seen.jsonOk.push(e.jsonOk);
      };
      try {
        r = await extract({ model, apiKey, pageText: t.page, url: `https://example.test/${t.id}`, onEvent });
      } catch (e) {
        console.log(`ERROR ${e.message}${seen.attempts > 1 ? " (during the retry)" : ""}`);
        rows.push({
          model, run, task: t.id, error: `API error on attempt ${seen.attempts}: ${e.message}`, ok: false, success: false,
          retried: seen.attempts > 1, jsonFirst: seen.jsonOk[0] ?? false, validFirst: false, firstErrors: seen.invalid[0] ?? [], misses: [],
        });
        continue;
      }
      const misses = r.ok ? grade(r.data, expected[t.id]) : ["no valid reply"];
      const row = {
        model, run, task: t.id,
        ok: r.ok,
        success: r.ok && misses.length === 0,
        jsonFirst: r.attempts[0].jsonOk,
        validFirst: r.attempts[0].ok,
        retried: r.attempts.length > 1,
        latencyMs: Math.round(r.latencyMs),
        ttftMs: Math.round(r.ttftMs),
        tokensIn: r.usage.input,
        tokensOut: r.usage.output,
        costUSD: r.costUSD,
        misses,
        warnings: r.warnings,
        firstErrors: r.attempts[0].errors,
        data: r.data,
      };
      rows.push(row);
      console.log(`${row.success ? "PASS" : "FAIL"} ${row.retried ? "(retried) " : ""}${(row.latencyMs / 1000).toFixed(1)}s $${row.costUSD.toFixed(5)}${misses.length ? "  " + misses.join(" | ") : ""}`);
    }
  }
}

// ---- summary table ----
const secs = (ms) => (ms == null ? "-" : `${(ms / 1000).toFixed(1)} s`);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
let md = `# TrialTrap: baseline results\n\n`;
const nRuns = Math.max(...rows.map((r) => r.run));
md += `${tasks.length} task pages x ${nRuns} run(s) per model. Generated ${new Date().toLocaleDateString("en-CA")}.\n\n`;
md += `| Model | Success | Valid JSON (1st try) | Passed all checks (1st try) | Valid after ≤1 retry | Retries | API errors | Median latency | Median first token | Est. cost / page | Est. total cost |\n`;
md += `|---|---|---|---|---|---|---|---|---|---|---|\n`;
const tableModels = [...new Set(rows.map((r) => r.model))];
for (const model of tableModels) {
  const rs = rows.filter((r) => r.model === model);
  if (!rs.length) continue;
  const n = rs.length;
  const done = rs.filter((r) => !r.error); // API errors have no latency or cost, so they are left out of both
  const cost = done.reduce((a, r) => a + r.costUSD, 0);
  md += `| ${MODELS[model].label} | ${pct(rs.filter((r) => r.success).length, n)} | ${pct(rs.filter((r) => r.jsonFirst).length, n)} | ${pct(rs.filter((r) => r.validFirst).length, n)} | ${pct(rs.filter((r) => r.ok).length, n)} | ${rs.filter((r) => r.retried).length} | ${n - done.length} | ${secs(median(done.map((r) => r.latencyMs)))} | ${secs(median(done.map((r) => r.ttftMs)))} | $${done.length ? (cost / done.length).toFixed(5) : "-"} | $${cost.toFixed(4)} |\n`;
}
md += `\n**Success** = the final reply passed every check and every graded fact in \`eval/expected.json\` was right (only facts the page states unambiguously are graded).\n`;
md += `**Valid JSON** = the first reply parsed as JSON. **Passed all checks** = it also matched the schema and every quoted red flag was found on the page (ignoring case, curly quotes and spacing).\n`;
md += `**Valid after ≤1 retry** = valid on the first try, or after the one retry that sends the validation errors back. **Retries** = how many times that retry actually ran.\n`;
md += `**Latency and cost** cover the whole run, retry included, and leave out API errors. **Est. cost** = tokens reported by the API x the list prices in \`src/core/providers.js\`, not an invoice.\n`;
const nErr = rows.filter((r) => r.error).length;
if (!rows.some((r) => r.retried)) {
  md += `\n**No retry ran in this eval.** ` + (nErr ? `${nErr} call(s) failed with an API error before any reply could be validated. ` : "") +
    (rows.every((r) => r.error || r.validFirst) ? "Every reply that arrived was valid on the first try. " : "") + "The retry path is tested offline by `npm test`.\n";
}
const nWarn = rows.filter((r) => r.warnings?.length).length;
if (nWarn) md += `\n${nWarn} final repl${nWarn === 1 ? "y" : "ies"} had a warning to double-check (see below). Warnings don't fail a reply.\n`;
if (typeof args.notes === "string") md += "\n" + readFileSync(args.notes, "utf8").trim() + "\n";
md += "\n";
md += `## Failures and retries\n\n| Model | Task | Run | What happened |\n|---|---|---|---|\n`;
for (const r of rows.filter((r) => !r.success || r.retried || r.warnings?.length)) {
  const what = [r.error, r.retried ? `retried after: ${r.firstErrors.join("; ")}` : "", r.success ? "" : r.misses?.join("; "), r.warnings?.length ? "warning: " + r.warnings.join("; ") : ""]
    .filter(Boolean).join(" / ").replace(/\|/g, "\\|");
  md += `| ${MODELS[r.model].label} | ${r.task} | ${r.run} | ${what} |\n`;
}
if (!rows.some((r) => !r.success || r.retried || r.warnings?.length)) md += `| - | - | - | None: every graded fact passed, and every reply was valid on the first try |\n`;
writeFileSync(new URL("./results.md", import.meta.url), md);
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(rows, null, 2));
console.log("\n" + md);
