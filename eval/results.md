# TrialTrap: baseline results

10 task pages x 1 run(s) per model. Generated 2026-12-19.

| Model | Success | Valid JSON (1st try) | Passed all checks (1st try) | Valid after ≤1 retry | Retries | API errors | Median latency | Median first token | Est. cost / page | Est. total cost |
|---|---|---|---|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | 90% | 90% | 90% | 100% | 1 | 0 | 4.2 s | 3.1 s | $0.00067 | $0.0067 |
| Gemini 3.8 Flash | 100% | 100% | 100% | 100% | 0 | 0 | 34.0 s | 33.0 s | $0.00159 | $0.0159 |
| GPT-5.4 mini | 100% | 100% | 100% | 100% | 0 | 0 | 3.4 s | 2.2 s | $0.00268 | $0.0268 |

**Success** = the final reply passed every check and every graded fact in `eval/expected.json` was right (only facts the page states unambiguously are graded).
**Valid JSON** = the first reply parsed as JSON. **Passed all checks** = it also matched the schema and every quoted red flag was found on the page (ignoring case, curly quotes and spacing).
**Valid after ≤1 retry** = valid on the first try, or after the one retry that sends the validation errors back. **Retries** = how many times that retry actually ran.
**Latency and cost** cover the whole run, retry included, and leave out API errors. **Est. cost** = tokens reported by the API x the list prices in `src/core/providers.js`, not an invoice.

## Run conditions

- **Gemini 3.8 Flash and GPT-5.4 mini** ran on 2026-12-18. **Claude Haiku 5.5** ran on 2026-12-19, on the same code, tasks and answer key, once an Anthropic key with credits was available.
- **Gemini ran on a free-tier key.** It returned HTTP 503 "high demand" and has a limit of 20 requests a day per model, so its latency is not representative. The free tier cost nothing; the cost columns are list-price estimates.
- **The Haiku retry is real.** On page 07 its first reply had extra text after the JSON object. The retry sent the parse error back, and the second reply passed every check.
- **Haiku's miss on page 01** is `cancellation.fee`: it returned `null` ("none stated") where the page says "No cancellation fees" (`0`). The schema's wording ("null if none stated") allows both readings; it was left unchanged, so the result stays comparable.
- 10 short pages are enough to check the pipeline, but too few to rank models.
- The first run scored 90% for Gemini and GPT because of a mistake in the answer key (page 01 fee: `null`, should be `0`). The key was fixed and the saved replies were regraded (`--regrade`), without calling the models again. The first-year-cost and injection-flag grading criteria were added after the 2026-12-18 run, and those replies were regraded against them; the recorded first-attempt results were left unchanged.

## Failures and retries

| Model | Task | Run | What happened |
|---|---|---|---|
| Claude Haiku 5.5 | 01-streaming-trial | 1 | cancellation.fee: want 0, got null |
| Claude Haiku 5.5 | 07-vpn | 1 | retried after: Not valid JSON: Unexpected non-whitespace character after JSON at position 2518 (line 1 column 2519) |
