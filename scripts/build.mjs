// Bundles the side panel (SDKs + zod) into dist/ and copies static files.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
cpSync("public", "dist", { recursive: true });
await build({
  entryPoints: ["src/panel/panel.js"],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome120",
  outfile: "dist/panel.js",
  minify: true,
  logLevel: "info",
});
console.log("Built dist/. Load it at chrome://extensions → Developer mode → Load unpacked.");
