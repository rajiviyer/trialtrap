// Offline test of the validate -> retry loop with a fake streaming model.
// No API key needed. Run: npm test
import assert from "node:assert/strict";
import { extract } from "../src/core/extract.js";

const page = "Try it free for 7 days, then $9.99 per month. Your plan renews automatically. Cancel online anytime.";
const good = {
  is_recurring: true, auto_renews: true, currency: "USD", intro_price: 0, intro_period_days: 7,
  regular_price: 9.99, billing_interval: "month", first_year_cost: 117.88,
  cancellation: { method: "online", notice_days: null, fee: null },
  red_flags: [{ issue: "Trial converts to paid automatically", severity: "medium", quote: "Your plan renews automatically." }],
  risk_score: 3, summary: "Free for a week, then $9.99 a month until you cancel online.",
};

function fake(replies) {
  const seen = [];
  const fn = async function* ({ messages }) {
    seen.push(messages.map((m) => m.text));
    const text = replies.shift();
    for (let i = 0; i < text.length; i += 20) yield text.slice(i, i + 20); // stream in chunks
    return { input: 100, output: 50, truncated: false };
  };
  return { fn, seen };
}
const run = (replies) => {
  const f = fake(replies);
  return extract({ model: "claude-haiku-5-5", apiKey: "x", pageText: page, streamFn: f.fn }).then((r) => ({ r, seen: f.seen }));
};

// 1. valid first time
let { r } = await run([JSON.stringify(good)]);
assert.equal(r.ok, true);
assert.equal(r.attempts.length, 1);

// 2. broken JSON -> retry gets the error -> fixed
let out = await run(["{ not json", JSON.stringify(good)]);
assert.equal(out.r.ok, true);
assert.equal(out.r.attempts.length, 2);
assert.match(out.seen[1].at(-1), /Not valid JSON/);
assert.equal(out.r.usage.input, 200);

// 3. made-up quote -> grounding check fails -> retry
const fakeQuote = { ...good, red_flags: [{ ...good.red_flags[0], quote: "We will charge you twice." }] };
out = await run([JSON.stringify(fakeQuote), JSON.stringify(good)]);
assert.equal(out.r.ok, true);
assert.match(out.seen[1].at(-1), /not on the page verbatim/);

// 4. schema error twice -> gives up after one retry
const bad = { ...good, risk_score: 42 };
out = await run([JSON.stringify(bad), JSON.stringify(bad)]);
assert.equal(out.r.ok, false);
assert.equal(out.r.attempts.length, 2);
assert.match(out.r.attempts[1].errors.join(), /risk_score/);

// 5. fenced JSON is tolerated
({ r } = await run(["```json\n" + JSON.stringify(good) + "\n```"]));
assert.equal(r.ok, true);

// 6. a low first-year cost is a warning to double-check, not a failure: no retry
const cheap = { ...good, intro_price: null, intro_period_days: 0, first_year_cost: 9.99 };
({ r } = await run([JSON.stringify(cheap)]));
assert.equal(r.ok, true);
assert.equal(r.attempts.length, 1);
assert.match(r.warnings.join(), /First-year cost/);
({ r } = await run([JSON.stringify({ ...cheap, first_year_cost: 119.88 })]));
assert.equal(r.warnings.length, 0);

console.log("selftest: 6/6 passed");
