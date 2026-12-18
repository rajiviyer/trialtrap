# TrialTrap: baseline results

10 task pages x 1 run(s) per model. Generated 2026-12-18.

| Model | Success | Valid JSON (1st try) | Passed all checks (1st try) | Valid after 1 retry | Median latency | Median first token | Avg cost / page | Total cost |
|---|---|---|---|---|---|---|---|---|
| Gemini 3.8 Flash | 100% | 100% | 100% | 100% | 33.0 s | 31.6 s | $0.00159 | $0.0159 |
| GPT-5.4 mini | 100% | 100% | 100% | 100% | 3.2 s | 1.9 s | $0.00268 | $0.0268 |

**Success** = the final reply passed every check and every graded fact in `eval/expected.json` was right.
**Valid JSON** = the first reply parsed as JSON. **Passed all checks** = it also matched the schema and every quoted red flag was found word-for-word on the page.
**Valid after 1 retry** = valid after at most one retry that included the validation errors. Latency covers the whole run, retry included.

## Failures and retries

| Model | Task | Run | What happened |
|---|---|---|---|
| - | - | - | None: every reply was right and valid on the first try |
