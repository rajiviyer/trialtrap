// Bundles the side panel (SDKs + zod) into dist/ and copies static files.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

// TRIALTRAP_DEMO=1 builds the showcase variant with the demo-only tamper mode (see showcase/record.mjs).
const DEMO = !!process.env.TRIALTRAP_DEMO;
const OUT = process.env.TRIALTRAP_OUT ?? "dist";
rmSync(OUT, { recursive: true, force: true });
cpSync("public", OUT, { recursive: true });
await build({
  entryPoints: ["src/panel/panel.js"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  outfile: `${OUT}/panel.js`,
  define: { __DEMO__: JSON.stringify(DEMO) },
  minify: true,
  logLevel: "info",
});
if (DEMO) console.log(`Built the showcase variant into ${OUT}/ (demo mode included).`);
else console.log("Built dist/. Load it at chrome://extensions → Developer mode → Load unpacked.");
