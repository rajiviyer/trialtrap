# YouTube

**Title:** TrialTrap: an AI Chrome extension that reads the fine print before you pay

**Description:**

Free trials that quietly turn into charges. Gyms you can only cancel by certified mail. "Cancel anytime" with a 12-month contract.
TrialTrap is a Chrome extension that reads any signup or checkout page and tells you, in seconds, what it really costs and how hard it is to cancel. Every red flag quotes the page word for word.

What's inside:
- Gemini Flash, Claude Haiku or GPT mini, with your own key
- The reply streams in live as JSON
- Every reply is validated: valid JSON, matches the schema, and every quote must appear on the page
- If a check fails, one retry with the exact error message (it fired for real once in the eval, and fixed the reply)
- Baseline eval: 10 tricky pages, 3 models (success, valid-JSON rate, latency, cost)
- Resists prompt injection hidden in the page

Chapters
0:00 The problem
0:12 Meet TrialTrap
0:17 Setup: bring your own key
0:33 Live demo: a gym signup
1:13 Schema validation and retry
1:31 Retry, proven live
1:57 Prompt injection
2:17 Results: 3 models, 10 pages
2:45 Recap

The demo pages and brands (IronPulse, StreamNest, CoreLoop) are fictional. The model replies in the video are real; the long wait for Gemini (free-tier key) is fast-forwarded, the stream is shown in slow motion, and in the retry demo the first reply is deliberately tampered with, as labeled on screen.

Built for an AI course assignment. Voice-over: Piper TTS. Music: original, played with the GeneralUser GS SoundFont.

**Tags:** chrome extension, gemini, llm, structured output, json schema, prompt injection, ai agent, subscription
