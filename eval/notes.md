## Run conditions (2026-12-18)

- **Gemini ran on a free-tier key.** It returned HTTP 503 "high demand" and has a limit of 20 requests a day per model, so its latency is not representative. The free tier cost nothing; the cost columns are list-price estimates.
- Claude Haiku 5.5 is supported but was not run, because no Anthropic key was available.
- 10 short pages are enough to check the pipeline, but too few to rank models.
- The first run scored 90%, because of a mistake in the answer key (page 01 fee: `null`, should be `0`). The key was fixed and the saved replies were regraded (`--regrade`), without calling the models again.
- The first-year-cost and injection-flag grading criteria were added after the run. The saved final replies were regraded against them; the recorded first-attempt results were left unchanged.
