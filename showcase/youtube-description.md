# YouTube

**Title:** TrialTrap: an AI Chrome extension that reads the fine print before you pay

**Description:**

Free trials that quietly turn into charges. Gyms you can only cancel by certified mail. "Cancel anytime" with a 12-month contract.
TrialTrap is a Chrome extension that reads any signup or checkout page and tells you, in seconds, what it really costs and how hard it is to cancel. Every red flag quotes the page, and every quote is checked against it.

Source code and results table: https://github.com/rajiviyer/trialtrap

What's inside:
- Claude Haiku or GPT mini, with your own key
- The reply streams in live as JSON
- Every reply is validated: valid JSON, matches the schema, and every quote must appear on the page
- If a check fails, one retry with the exact error message (it fired for real once in the eval, and fixed the reply)
- Baseline eval: 10 tricky pages, 2 models (success, valid-JSON rate, latency, cost)
- Resists prompt injection hidden in the page

Chapters
0:00 The problem
0:12 Meet TrialTrap
0:18 Setup: bring your own key
0:35 Live demo: a gym signup
1:09 Schema validation and retry
1:27 Retry, proven live
1:53 Prompt injection
2:11 Results: 2 models, 10 pages
2:36 Recap

The demo pages and brands (IronPulse, StreamNest, CoreLoop) are fictional. The model replies in the video are real; any long wait for a reply is fast-forwarded, a fast stream is shown in slow motion, and in the retry demo the first reply is deliberately tampered with, as labeled on screen.

Built for an AI course assignment. Voice-over: Piper TTS. Music: original, played with the GeneralUser GS SoundFont.

**Tags:** chrome extension, claude haiku, gpt, llm, structured output, json schema, prompt injection, ai agent, subscription
