// Baseline eval: every task page x every model, same code path as the extension.
// Usage: npm run eval            (keys from .env: ANTHROPIC_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY)
//        npm run eval -- --runs 3 --models claude-haiku-5-5
//        npm run eval -- --regrade   (re-score saved replies after editing expected.json; no API calls)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extract } from "../src/core/extract.js";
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
    if (!r.ok) continue;
    r.misses = grade(r.data, expected[r.task]);
    r.success = r.misses.length === 0;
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
      try {
        r = await extract({ model, apiKey, pageText: t.page, url: `https://example.test/${t.id}` });
      } catch (e) {
        console.log(`ERROR ${e.message}`);
        rows.push({ model, run, task: t.id, error: e.message, ok: false, success: false, attempts: [] });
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
        firstErrors: r.attempts[0].errors,
        data: r.data,
      };
      rows.push(row);
      console.log(`${row.success ? "PASS" : "FAIL"} ${row.retried ? "(retried) " : ""}${(row.latencyMs / 1000).toFixed(1)}s $${row.costUSD.toFixed(5)}${misses.length ? "  " + misses.join(" | ") : ""}`);
    }
  }
}

// ---- summary table ----
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");
const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
};
let md = `# TrialTrap: baseline results\n\n`;
const nRuns = Math.max(...rows.map((r) => r.run));
md += `${tasks.length} task pages x ${nRuns} run(s) per model. Generated ${new Date().toISOString().slice(0, 10)}.\n\n`;
md += `| Model | Success | Valid JSON (1st try) | Passed all checks (1st try) | Valid after 1 retry | Median latency | Median first token | Avg cost / page | Total cost |\n`;
md += `|---|---|---|---|---|---|---|---|---|\n`;
const tableModels = [...new Set(rows.map((r) => r.model))];
for (const model of tableModels) {
  const rs = rows.filter((r) => r.model === model);
  if (!rs.length) continue;
  const n = rs.length;
  const cost = rs.reduce((a, r) => a + (r.costUSD ?? 0), 0);
  md += `| ${MODELS[model].label} | ${pct(rs.filter((r) => r.success).length, n)} | ${pct(rs.filter((r) => r.jsonFirst).length, n)} | ${pct(rs.filter((r) => r.validFirst).length, n)} | ${pct(rs.filter((r) => r.ok).length, n)} | ${(median(rs.map((r) => r.latencyMs)) / 1000).toFixed(1)} s | ${(median(rs.map((r) => r.ttftMs)) / 1000).toFixed(1)} s | $${(cost / n).toFixed(5)} | $${cost.toFixed(4)} |\n`;
}
md += `\n**Success** = the final reply passed every check and every graded fact in \`eval/expected.json\` was right.\n`;
md += `**Valid JSON** = the first reply parsed as JSON. **Passed all checks** = it also matched the schema and every quoted red flag was found word-for-word on the page.\n`;
md += `**Valid after 1 retry** = valid after at most one retry that included the validation errors. Latency covers the whole run, retry included.\n\n`;
md += `## Failures and retries\n\n| Model | Task | Run | What happened |\n|---|---|---|---|\n`;
for (const r of rows.filter((r) => !r.success || r.retried)) {
  const what = [r.error, r.retried ? `retried after: ${r.firstErrors.join("; ")}` : "", r.success ? "" : r.misses?.join("; ")]
    .filter(Boolean).join(" / ").replace(/\|/g, "\\|");
  md += `| ${MODELS[r.model].label} | ${r.task} | ${r.run} | ${what} |\n`;
}
if (!rows.some((r) => !r.success || r.retried)) md += `| - | - | - | None: every reply was right and valid on the first try |\n`;
writeFileSync(new URL("./results.md", import.meta.url), md);
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(rows, null, 2));
console.log("\n" + md);
