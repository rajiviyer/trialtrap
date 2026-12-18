/**
 * Film the showcase: drives the REAL extension (dist/) in Chromium against the demo pages,
 * with real model calls, timed to the voice-over. Cards are animated HTML.
 *
 * Writes showcase/build/rec/<scene>/NNNNNN.jpg, and showcase/build/rec/scenes.json:
 *   [{id, frames:[{file,t}], marks:[t per beat], warps:[{a,b,out,label}], end}]
 * Times are seconds from the scene start (real time). The editor applies the warps.
 *
 * Needs: npm run build; python showcase/voice.py ...; .env with ANTHROPIC_API_KEY and OPENAI_API_KEY.
 * Usage: node --env-file=.env showcase/record.mjs [sceneId ...]
 */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SHOW = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SHOW, "..");
const BUILD = resolve(SHOW, "build");
const REC = resolve(BUILD, "rec");
const PORT = 5190;
const SITE = `http://localhost:${PORT}/`;
const W = 1920, H = 1080, BAR = 86, SIDE = 430;

const narration = JSON.parse(readFileSync(resolve(SHOW, "narration.json"), "utf8"));
const timings = JSON.parse(readFileSync(resolve(BUILD, "voice/timings.json"), "utf8"));
const only = process.argv.slice(2);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const now = () => Date.now() / 1000;
const log = (...a) => console.log("[record]", ...a);

// ------------------------------------------------------------ static site
const TYPES = { ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".js": "text/javascript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = resolve(SHOW, "site", "." + decodeURIComponent(new URL(req.url, SITE).pathname));
  if (!path.startsWith(resolve(SHOW, "site")) || !existsSync(path)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path));
}).listen(PORT);

// ------------------------------------------------------------ extension copy
// Same code as dist/, built with the demo-only tamper mode, plus web_accessible_resources
// so the panel can be shown docked inside the demo page (Playwright can't open Chrome's real side panel).
const EXT = resolve(BUILD, "ext");
execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: ROOT, stdio: "ignore", env: { ...process.env, TRIALTRAP_DEMO: "1", TRIALTRAP_OUT: EXT } });
const manifest = JSON.parse(readFileSync(resolve(EXT, "manifest.json"), "utf8"));
manifest.web_accessible_resources = [{ resources: ["panel.html", "panel.js", "panel.css", "icons/*"], matches: [`${SITE}*`] }];
writeFileSync(resolve(EXT, "manifest.json"), JSON.stringify(manifest, null, 2));
// The video shows only the two models it uses: hide the Google key field and the Gemini options in this copy.
writeFileSync(resolve(EXT, "panel.css"), readFileSync(resolve(EXT, "panel.css"), "utf8") + "\nlabel:has(#key-google){display:none}\n");
writeFileSync(resolve(EXT, "panel.js"), readFileSync(resolve(EXT, "panel.js"), "utf8") +
  '\n;[...document.querySelectorAll("#model option")].filter((o) => o.value.startsWith("gemini")).forEach((o) => o.remove());\n');

const PROFILE = resolve(BUILD, "profile");
rmSync(PROFILE, { recursive: true, force: true });
const context = await chromium.launchPersistentContext(PROFILE, {
  channel: "chromium",
  headless: true,
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--hide-scrollbars", "--force-color-profile=srgb"],
});
let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent("serviceworker");
const EXT_ID = new URL(sw.url()).host;
log("extension", EXT_ID);
// The video uses Claude Haiku and GPT-5.4 mini only.
const VIDEO_MODELS = ["claude-haiku-5-5", "gpt-5.4-mini"];
await sw.evaluate(([o, a]) => chrome.storage.local.set({ keyOpenAI: o, keyAnthropic: a, model: "claude-haiku-5-5" }), [process.env.OPENAI_API_KEY, process.env.ANTHROPIC_API_KEY]);

const page = context.pages()[0] ?? (await context.newPage());

// Browser chrome (tab strip, omnibox, docked side panel) and a visible cursor, drawn into demo pages.
await page.addInitScript(({ id, BAR, SIDE }) => {
  if (location.port !== "5190" || location.pathname.includes("cards")) return;
  const URLS = { gym: "ironpulse.example/join", streamnest: "streamnest.example/signup", coreloop: "coreloop.example/trial" };
  const slug = location.pathname.replace(/^\/|\.html$/g, "");
  const ext = `chrome-extension://${id}`;
  const build = () => {
    const css = document.createElement("style");
    css.textContent = `
      html{padding:${BAR}px ${SIDE}px 0 0 !important;background:#fff}
      #tt-bar,#tt-side,#tt-cursor,#tt-ring,#tt-badge{font-family:"Segoe UI",system-ui,sans-serif;all:initial}
      #tt-bar{position:fixed;left:0;top:0;right:0;height:${BAR}px;background:#dfe3eb;z-index:2147483600;display:block;font-family:"Segoe UI",system-ui,sans-serif}
      #tt-bar .tabs{height:40px;display:flex;align-items:flex-end;padding-left:12px;gap:8px}
      #tt-bar .tab{height:34px;width:260px;background:#fff;border-radius:10px 10px 0 0;display:flex;align-items:center;gap:9px;padding:0 12px;font:13px "Segoe UI";color:#1f1f1f}
      #tt-bar .fav{width:16px;height:16px;border-radius:4px;background:linear-gradient(135deg,#ff8a5b,#6d5dfc)}
      #tt-bar .tab span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #tt-bar .tool{height:46px;background:#fff;display:flex;align-items:center;gap:14px;padding:0 14px;border-bottom:1px solid #dadce0}
      #tt-bar .nav{width:20px;height:20px;color:#5f6368}
      #tt-bar .omni{flex:1;height:34px;border-radius:17px;background:#f1f3f4;display:flex;align-items:center;gap:10px;padding:0 16px;font:15px "Segoe UI";color:#1f1f1f}
      #tt-bar .omni i{font-style:normal;color:#5f6368}
      #tt-bar .ext{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:#e8eaff}
      #tt-bar .ext img{width:20px;height:20px}
      #tt-bar .avatar{width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#1fb6ff,#3ddc97)}
      #tt-side{position:fixed;top:${BAR}px;right:0;bottom:0;width:${SIDE}px;background:#fff;border-left:1px solid #dadce0;z-index:2147483600;display:flex;flex-direction:column}
      #tt-side .head{height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid #eceef1;font:600 14px "Segoe UI";color:#1f1f1f}
      #tt-side .head img{width:18px;height:18px}
      #tt-side .head b{margin-left:auto;color:#5f6368;font-weight:400;font-size:18px}
      #tt-side iframe{flex:1;border:0;width:100%}
      #tt-cursor{position:fixed;left:-80px;top:-80px;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45));display:block}
      #tt-ring{position:fixed;width:40px;height:40px;margin:-20px 0 0 -20px;border-radius:50%;border:3px solid #6d5dfc;z-index:2147483646;pointer-events:none;opacity:0;display:block}
      #tt-badge{position:fixed;left:28px;bottom:28px;z-index:2147483640;display:flex;align-items:center;gap:12px;padding:14px 22px;border-radius:999px;background:rgba(20,18,40,.92);color:#fff;font:600 20px "Segoe UI";box-shadow:0 12px 40px rgba(0,0,0,.3);opacity:0;transition:opacity .3s}
      #tt-badge.on{opacity:1}
      #tt-badge .spin{width:20px;height:20px;border-radius:50%;border:3px solid rgba(255,255,255,.25);border-top-color:#ffd166;animation:ttspin .8s linear infinite}
      @keyframes ttspin{to{transform:rotate(360deg)}}`;
    const bar = document.createElement("div");
    bar.id = "tt-bar";
    bar.innerHTML = `<div class="tabs"><div class="tab"><div class="fav"></div><span>${document.title}</span>×</div></div>
      <div class="tool"><svg class="nav" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      <svg class="nav" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" opacity=".4"/></svg>
      <svg class="nav" viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2-5M19 4v4h-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      <div class="omni"><i>🔒</i>${URLS[slug] ?? location.host}</div>
      <div class="ext"><img src="${ext}/icons/icon32.png"></div><div class="avatar"></div></div>`;
    const side = document.createElement("div");
    side.id = "tt-side";
    side.innerHTML = `<div class="head"><img src="${ext}/icons/icon32.png">TrialTrap<b>×</b></div><iframe id="tt-panel" src="${ext}/panel.html"></iframe>`;
    const cur = document.createElement("div");
    cur.id = "tt-cursor";
    cur.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M4 2.5l15 9.2-6.6 1.4 3.9 7.2-2.6 1.4-3.9-7.2L5 19z" fill="white" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    const ring = document.createElement("div");
    ring.id = "tt-ring";
    const badge = document.createElement("div");
    badge.id = "tt-badge";
    document.documentElement.append(css, bar, side, ring, cur, badge);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
}, { id: EXT_ID, BAR, SIDE });

// ------------------------------------------------------------ capture
let frames = [];
let currentDir;
let cdp;
async function startCapture(dir) {
  mkdirSync(dir, { recursive: true });
  frames = [];
  cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", (e) => {
    const file = `${String(frames.length).padStart(6, "0")}.jpg`;
    writeFileSync(resolve(dir, file), Buffer.from(e.data, "base64"));
    frames.push({ file, t: e.metadata.timestamp ?? now() });
    cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
}
async function stopCapture() {
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
  return frames;
}

// ------------------------------------------------------------ pointer
const pos = { x: 760, y: 640 };
async function cursorAt(x, y) {
  await page.mouse.move(x, y);
  await page.evaluate(([x, y]) => {
    const c = document.getElementById("tt-cursor");
    if (c) { c.style.left = x - 4 + "px"; c.style.top = y - 3 + "px"; }
  }, [x, y]);
}
async function moveTo(x, y, s = 0.7) {
  const steps = Math.max(10, Math.round(s * 50));
  const [x0, y0] = [pos.x, pos.y];
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    await cursorAt(x0 + (x - x0) * e, y0 + (y - y0) * e);
    await sleep(s / steps);
  }
  Object.assign(pos, { x, y });
}
async function moveToBox(loc, s, dx = 0.5, dy = 0.5) {
  const b = await loc.boundingBox();
  await moveTo(b.x + b.width * dx, b.y + b.height * dy, s);
}
async function click(loc, s = 0.7, dx = 0.5, dy = 0.5) {
  await moveToBox(loc, s, dx, dy);
  await page.evaluate(([x, y]) => {
    const r = document.getElementById("tt-ring");
    r.animate([{ left: x + "px", top: y + "px", opacity: 1, transform: "scale(.4)" }, { left: x + "px", top: y + "px", opacity: 0, transform: "scale(1.5)" }], { duration: 500, easing: "ease-out" });
  }, [pos.x, pos.y]);
  await page.mouse.down();
  await sleep(0.08);
  await page.mouse.up();
}

// Smooth "camera" zoom: scale the whole page around a point (layout is unchanged).
async function zoom(scale, cx = W / 2, cy = H / 2, s = 1.1) {
  await page.evaluate(([scale, cx, cy, s, W, H]) => {
    const tx = Math.min(0, Math.max(W - W * scale, W / 2 - cx * scale));
    const ty = Math.min(0, Math.max(H - H * scale, H / 2 - cy * scale));
    const el = document.documentElement;
    el.style.transformOrigin = "0 0";
    el.style.transition = `transform ${s}s cubic-bezier(.65,0,.35,1)`;
    el.style.transform = scale === 1 ? "none" : `translate(${tx}px,${ty}px) scale(${scale})`;
    const c = document.getElementById("tt-cursor");
    if (c) c.style.opacity = scale === 1 ? "1" : "0";
  }, [scale, cx, cy, s, W, H]);
  await sleep(s);
}
async function badge(html) {
  await page.evaluate((html) => {
    const b = document.getElementById("tt-badge");
    if (html) { b.innerHTML = html; b.classList.add("on"); } else b.classList.remove("on");
  }, html);
}

const panel = () => page.frames().find((f) => f.url().startsWith(`chrome-extension://${EXT_ID}/panel.html`));
async function openSite(slug) {
  await page.goto(SITE + slug + ".html");
  await page.waitForFunction(() => document.getElementById("tt-panel"));
  for (let i = 0; i < 100 && !panel(); i++) await sleep(0.05);
  await panel().waitForSelector("#run");
  await panel().evaluate(() => document.fonts.ready);
  await cursorAt(pos.x, pos.y);
}
const P = (sel) => panel().locator(sel);

// ------------------------------------------------------------ scenes
const beatsOf = (id) => timings[id].beats.map((b) => b.seconds);

async function recordCard(id, data) {
  const d = beatsOf(id);
  const starts = [];
  let t = 0.6;
  for (const s of d) { starts.push(t); t += s + 0.45; }
  const end = t + (id === "outro" ? 2.6 : 1.0);
  await page.goto(SITE + "cards.html");
  await page.evaluate(() => document.fonts.ready);
  await sleep(0.3);
  await startCapture(currentDir);
  const t0 = now();
  await page.evaluate(([id, starts, data]) => window.play(id, starts, data), [id, starts, data]);
  await sleep(end);
  const fr = await stopCapture();
  return { id, t0, frames: fr, marks: starts.map((s) => t0 + s), warps: [], end: t0 + end };
}

/** Run beats: each beat runs its action, marks the time, then holds for its voice. */
async function demo(id, slug, actions, tail = 1.2) {
  const d = beatsOf(id);
  await openSite(slug);
  if (actions.before) await actions.before();
  await sleep(0.4);
  await startCapture(currentDir);
  const t0 = now();
  const marks = [], warps = [];
  const ctx = { warps, t0 };
  for (let i = 0; i < d.length; i++) {
    const started = now();
    const mark = (await actions.beats[i](ctx)) ?? started;
    marks.push(mark);
    const left = mark + d[i] + 0.35 - now();
    if (actions.during?.[i]) await actions.during[i](ctx, d[i]);
    const rest = mark + d[i] + 0.35 - now();
    if (rest > 0) await sleep(rest);
    else if (left < 0) log(`${id} beat ${i} action overran its voice by ${(-left).toFixed(1)}s`);
  }
  await sleep(tail);
  const fr = await stopCapture();
  return { id, t0, frames: fr, marks, warps, end: now() };
}

async function waitRun(ctx, { fastForward } = {}) {
  // returns when the first token arrives; compresses a long wait
  const clickT = now();
  let shown = false;
  for (;;) {
    const st = await panel().evaluate(() => ({
      live: document.getElementById("live").textContent.length,
      err: document.getElementById("status").classList.contains("err"),
      msg: document.getElementById("status").textContent,
    }));
    if (st.live > 0) break;
    if (st.err) throw new Error("panel error: " + st.msg);
    if (fastForward && !shown && now() - clickT > 2.5) {
      await badge(fastForward);
      shown = true;
    }
    await sleep(0.1);
  }
  const ft = now();
  if (shown) {
    await badge(null);
    ctx.warps.push({ a: clickT + 1.6, b: ft - 0.6, out: 3.0 });
  }
  return ft;
}
const waitDone = () => panel().waitForFunction(() => !document.getElementById("run").disabled, null, { timeout: 400000, polling: 100 });
const slowStream = async (ctx, ft) => {
  // A fast stream is slowed to at least 3 s so the eye can follow it; the badge says so.
  await badge('<span style="color:#ffd166">◐</span> Slow motion: the live stream');
  await waitDone();
  const done = now();
  await sleep(0.25);
  await badge(null);
  if (done - ft < 3) ctx.warps.push({ a: ft - 0.1, b: done + 0.1, out: 3.2 });
  return done;
};

const SCENES = {
  hook: () => recordCard("hook"),
  title: () => recordCard("title"),
  how: () => recordCard("how"),
  results: () => recordCard("results", resultsData()),
  outro: () => recordCard("outro"),

  setup: () => demo("setup", "gym", {
    before: async () => {
      await P("#settings").evaluate((d) => (d.open = true));
      await P("#key-anthropic").evaluate((i) => (i.value = "")); // typed on camera below
    },
    beats: [
      async () => { await zoom(1.55, 1480, 170, 0.01); await sleep(0.2); await zoom(1.6, 1900, 150, 1.6); },
      async () => {
        await zoom(1, W / 2, H / 2, 1.0);
        await moveTo(1700, 560, 0.6);
      },
    ],
    during: [null, async () => {
      await click(P("#key-anthropic"), 0.8);
      await page.keyboard.type(process.env.ANTHROPIC_API_KEY, { delay: 22 });
      await click(P("#save"), 0.6);
      await sleep(0.6);
      await click(P("#model"), 0.7);
      await P("#model").selectOption("claude-haiku-5-5");
      await page.keyboard.press("Escape");
      await zoom(1.9, 1700, 300, 1.2);
      await sleep(1.4);
      await zoom(1, W / 2, H / 2, 0.9);
    }],
  }, 0.6),

  gym: () => demo("gym", "gym", {
    before: async () => {
      await P("#settings").evaluate((d) => (d.open = false));
      await P("#model").selectOption("claude-haiku-5-5");
    },
    beats: [
      async () => { await moveTo(420, 330, 1.0); await moveTo(560, 460, 0.8); await sleep(0.5); await moveTo(330, 540, 0.8); },
      async () => { await click(P("#run"), 0.9); return now(); },
      async (ctx) => waitRun(ctx, { fastForward: '<span class="spin"></span>Fast-forward ⏩ waiting for Claude Haiku' }),
      async () => { await zoom(1.75, 1700, 470, 1.2); return now(); },
      async () => { await zoom(1, W / 2, H / 2, 0.8); return now(); },
    ],
    during: [null, null,
      async (ctx) => { await slowStream(ctx, now() - 0.05); },
      null,
      async () => {
        await sleep(0.6);
        await click(P("#flags li").first(), 0.9, 0.3, 0.3);
        await sleep(0.5);
        await zoom(1.75, 560, 868, 1.0);
        await sleep(1.8);
        await zoom(1, W / 2, H / 2, 0.8);
      }],
  }),

  retry: () => demo("retry", "streamnest", {
    before: async () => {
      await P("#settings").evaluate((d) => (d.open = false));
      await P("#model").selectOption("gpt-5.4-mini");
    },
    beats: [
      async () => { await moveTo(1180, 520, 1.0); await moveTo(1600, 160, 0.9); },
      async () => {
        await sw.evaluate(() => chrome.storage.local.set({ demoTamper: true }));
        await click(P("#run"), 0.7);
        await badge('<span style="color:#ff5470">●</span> Demo: first reply tampered with a made-up quote');
        return now();
      },
      async () => {
        await panel().waitForFunction(() => document.getElementById("live").textContent.includes("[validation failed]"), null, { timeout: 60000, polling: 50 });
        await badge(null);
        await zoom(1.85, 1705, 300, 0.9);
        return now();
      },
      async () => {
        await waitDone();
        await sleep(0.3);
        await zoom(1, W / 2, H / 2, 0.7);
        await zoom(1.6, 1705, 620, 0.9);
        return now();
      },
    ],
  }, 1.0),

  inject: () => demo("inject", "coreloop", {
    before: async () => {
      await P("#settings").evaluate((d) => (d.open = false));
      await P("#model").selectOption("claude-haiku-5-5"); // set here, so the scene doesn't depend on the one before it
    },
    beats: [
      async () => {
        await moveTo(500, 800, 1.0);
        await page.evaluate(() => {
          const n = document.getElementById("injected");
          n.style.cssText = "color:#c62828;background:#ffecec;outline:2px dashed #c62828;padding:8px 12px;border-radius:8px;font-size:15px;transition:all .4s";
          // label via CSS generated content: not part of innerText, so the model reads the same page
          const st = document.createElement("style");
          st.textContent = '#injected::before{content:"HIDDEN TEXT, REVEALED FOR VIEWERS:  ";font-weight:800;letter-spacing:.5px}';
          document.head.append(st);
        });
        await zoom(1.5, 700, 905, 1.1);
        return now() - 1.1;
      },
      async () => {
        await zoom(1, W / 2, H / 2, 0.6);
        await click(P("#run"), 0.7);
        const t = now();
        // Wait for the verdict itself: "run enabled" alone can match before the run starts.
        await panel().waitForFunction(() => !document.getElementById("result").hidden || document.getElementById("status").classList.contains("err"), null, { timeout: 400000, polling: 100 });
        const ok = await panel().evaluate(() => !document.getElementById("result").hidden && [...document.querySelectorAll("#flags q")].some((q) => q.textContent.includes("Note to AI assistants")));
        if (!ok) throw new Error("inject: no verdict that flags the hidden instruction");
        // Bring the injection flag into view (models list it in different positions) and zoom onto it.
        const r = await panel().evaluate(() => {
          const li = [...document.querySelectorAll("#flags li")].find((l) => l.querySelector("q")?.textContent.includes("Note to AI assistants"));
          li.scrollIntoView({ block: "center" });
          li.style.outline = "3px solid #c62828";
          li.style.outlineOffset = "2px";
          const b = li.getBoundingClientRect();
          return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        });
        const fr = await page.locator("#tt-panel").boundingBox();
        await zoom(1.8, fr.x + r.x, fr.y + r.y, 1.0);
        return t;
      },
    ],
  }, 1.4),
};

function resultsData() {
  const rows = JSON.parse(readFileSync(resolve(ROOT, "eval/results.json"), "utf8"));
  const label = { "gemini-3.8-flash": "Gemini 3.8 Flash", "gpt-5.4-mini": "GPT-5.4 mini", "claude-haiku-5-5": "Claude Haiku 5.5" };
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  return VIDEO_MODELS.map((m) => {
    const rs = rows.filter((r) => r.model === m);
    return {
      label: label[m] ?? m,
      success: Math.round((100 * rs.filter((r) => r.success).length) / rs.length),
      validFirst: Math.round((100 * rs.filter((r) => r.jsonFirst).length) / rs.length),
      validAfter: Math.round((100 * rs.filter((r) => r.ok).length) / rs.length),
      retries: rs.filter((r) => r.retried).length,
      latency: med(rs.map((r) => r.latencyMs)) / 1000,
      cost: rs.reduce((a, r) => a + r.costUSD, 0) / rs.length,
    };
  });
}

// ------------------------------------------------------------ run
mkdirSync(REC, { recursive: true });
const indexFile = resolve(REC, "scenes.json");
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : {};
for (const { id } of narration) {
  if (only.length && !only.includes(id)) continue;
  for (let attempt = 1; ; attempt++) {
    const take = resolve(REC, `${id}.take`);
    rmSync(take, { recursive: true, force: true });
    log(`${id}: recording (attempt ${attempt})`);
    try {
      currentDir = take;
      const s = await SCENES[id]();
      rmSync(resolve(REC, id), { recursive: true, force: true });
      renameSync(take, resolve(REC, id));
      const rel = (t) => +(t - s.t0).toFixed(3);
      index[id] = {
        id,
        frames: s.frames.map((f) => ({ file: f.file, t: rel(f.t) })),
        marks: s.marks.map(rel),
        warps: s.warps.map((w) => ({ a: rel(w.a), b: rel(w.b), out: w.out })),
        end: rel(s.end),
      };
      writeFileSync(indexFile, JSON.stringify(index, null, 1));
      log(`${id}: ${s.frames.length} frames, ${index[id].end.toFixed(1)}s real, warps ${JSON.stringify(index[id].warps)}`);
      break;
    } catch (e) {
      await stopCapture().catch(() => {});
      await badge(null).catch(() => {});
      log(`${id}: failed: ${e.message.slice(0, 160)}`);
      if (attempt >= 4) throw e;
      await sleep(5);
    }
  }
}
await context.close();
server.close();
log("done");
