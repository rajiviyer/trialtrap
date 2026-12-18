## Run conditions

- **Gemini 3.8 Flash and GPT-5.4 mini** ran on 2026-12-18. **Claude Haiku 5.5** ran on 2026-12-19, on the same code, tasks and answer key, once an Anthropic key with credits was available.
- **Gemini ran on a free-tier key.** It returned HTTP 503 "high demand" and has a limit of 20 requests a day per model, so its latency is not representative. The free tier cost nothing; the cost columns are list-price estimates.
- **The Haiku retry is real.** On page 07 its first reply had extra text after the JSON object. The retry sent the parse error back, and the second reply passed every check.
- **Haiku's miss on page 01** is `cancellation.fee`: it returned `null` ("none stated") where the page says "No cancellation fees" (`0`). The schema's wording ("null if none stated") allows both readings; it was left unchanged, so the result stays comparable.
- 10 short pages are enough to check the pipeline, but too few to rank models.
- The first run scored 90% for Gemini and GPT because of a mistake in the answer key (page 01 fee: `null`, should be `0`). The key was fixed and the saved replies were regraded (`--regrade`), without calling the models again. The first-year-cost and injection-flag grading criteria were added after the 2026-12-18 run, and those replies were regraded against them; the recorded first-attempt results were left unchanged.
