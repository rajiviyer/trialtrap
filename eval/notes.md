## Run conditions

- **GPT-5.4 mini** ran live on 2026-12-18. Its saved final replies were then regraded offline against the checks and answer key as they stood on 2026-12-19. Its first-attempt results come from the original run. **Claude Haiku 5.5** ran live on 2026-12-19 on that final code.
- **The Haiku retry is real.** On page 07 its first reply had extra text after the JSON object. The retry sent the parse error back, and the second reply passed every check.
- **Haiku's miss on page 01** is `cancellation.fee`. It returned `null` ("none stated"), but the page says "No cancellation fees", which is `0`. The schema's wording ("null if none stated") allows both readings. It was left unchanged so the two results stay comparable.
- 10 short pages are enough to check the pipeline, but too few to rank models.
- GPT's first run scored 90% because of a mistake in the answer key: page 01's fee was `null` and should be `0`. The key was fixed and the saved replies were regraded with `--regrade`, without calling the model again. The first-year-cost and injection-flag grading criteria were added after the 2026-12-18 run, and GPT's replies were regraded against them. The recorded first-attempt results were left unchanged.
