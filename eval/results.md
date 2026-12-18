# TrialTrap: baseline results

10 task pages x 1 run(s) per model. Generated 2026-12-19.

| Model | Success | Valid JSON (1st try) | Passed all checks (1st try) | Valid after ≤1 retry | Retries | API errors | Median latency | Median first token | Est. cost / page | Est. total cost |
|---|---|---|---|---|---|---|---|---|---|---|
| Claude Haiku 5.5 | 90% | 90% | 90% | 100% | 1 | 0 | 4.2 s | 3.1 s | $0.00067 | $0.0067 |
| GPT-5.4 mini | 100% | 100% | 100% | 100% | 0 | 0 | 3.4 s | 2.2 s | $0.00268 | $0.0268 |

**Success** = the final reply passed every check and every graded fact in `eval/expected.json` was right (only facts the page states unambiguously are graded).
**Valid JSON** = the first reply parsed as JSON. **Passed all checks** = it also matched the schema and every quoted red flag was found on the page (ignoring case, curly quotes and spacing).
**Valid after ≤1 retry** = valid on the first try, or after the one retry that sends the validation errors back. **Retries** = how many times that retry actually ran.
**Latency and cost** cover the whole run, retry included, and leave out API errors. **Est. cost** = tokens reported by the API x the list prices in `src/core/providers.js`, not an invoice.

## Run conditions

- **GPT-5.4 mini** ran live on 2026-12-18. Its saved final replies were then regraded offline against the checks and answer key as they stood on 2026-12-19. Its first-attempt results come from the original run. **Claude Haiku 5.5** ran live on 2026-12-19 on that final code.
- **The Haiku retry is real.** On page 07 its first reply had extra text after the JSON object. The retry sent the parse error back, and the second reply passed every check.
- **Haiku's miss on page 01** is `cancellation.fee`. It returned `null` ("none stated"), but the page says "No cancellation fees", which is `0`. The schema's wording ("null if none stated") allows both readings. It was left unchanged so the two results stay comparable.
- 10 short pages are enough to check the pipeline, but too few to rank models.
- GPT's first run scored 90% because of a mistake in the answer key: page 01's fee was `null` and should be `0`. The key was fixed and the saved replies were regraded with `--regrade`, without calling the model again. The first-year-cost and injection-flag grading criteria were added after the 2026-12-18 run, and GPT's replies were regraded against them. The recorded first-attempt results were left unchanged.

## Failures and retries

| Model | Task | Run | What happened |
|---|---|---|---|
| Claude Haiku 5.5 | 01-streaming-trial | 1 | cancellation.fee: want 0, got null |
| Claude Haiku 5.5 | 07-vpn | 1 | retried after: Not valid JSON: Unexpected non-whitespace character after JSON at position 2518 (line 1 column 2519) |
