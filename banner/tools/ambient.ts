// Renders the ambient README loop (ambient.js) in one or more intensities and encodes it.
//
//   bun tools/ambient.ts                          → all three presets, 16 s @ 20 fps
//   bun tools/ambient.ts balanced --T 16 --fps 20 --crf 34
//   bun tools/ambient.ts --page                   → only rewrite the comparison page
//   bun tools/ambient.ts expressive --publish     → also copy it to ../assets/banner.avif (README)
//
// Output per preset in banner/preview/ambient/: <preset>.avif (animated AVIF, the README
// candidate), <preset>.mp4 (for viewing anywhere), and with --webp an animated WebP for
// size comparison. Frames are rendered at 2000 × 667 with a fixed clock and a seeded RNG.
// Needs ffmpeg with libsvtav1, plus img2webp for --webp.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync, statSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { $ } from "bun";
import { serve } from "./serve.ts";

const args = process.argv.slice(2);
const opt = (k: string, d: number) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
const presets = args.filter((a) => ["subtle", "balanced", "expressive"].includes(a));
const PRESETS = presets.length ? presets : ["subtle", "balanced", "expressive"];
const T = opt("T", 16), FPS = opt("fps", 20), CRF = opt("crf", 34), SEED = opt("seed", 4242);
const OUT = join(import.meta.dir, "..", "preview", "ambient");
mkdirSync(OUT, { recursive: true });
const kb = (f: string) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

if (!args.includes("--page")) await render();

async function render() {
const server = serve(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2000, height: 667 } });
page.on("pageerror", (e) => console.error("[page]", e.message));
await page.goto(`http://localhost:${server.port}/banner/tools/capture.html?scale=1`);
await page.evaluate(() => (window as any).HB_READY);

for (const preset of PRESETS) {
  const dir = join(tmpdir(), `hb-ambient-${preset}`);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const n: number = await page.evaluate(({ p, T, f, s }) => (window as any).ambientPlan(p, T, f, s), { p: preset, T, f: FPS, s: SEED });
  const seam: number = await page.evaluate(() => (window as any).ambientSeam());
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const url: string = await page.evaluate((i) => (window as any).ambientFrameAt(i), i);
    writeFileSync(join(dir, `f${String(i).padStart(4, "0")}.png`), Buffer.from(url.split(",")[1], "base64"));
  }
  const seq = join(dir, "f%04d.png");
  const avif = join(OUT, `${preset}.avif`), mp4 = join(OUT, `${preset}.mp4`);
  await $`ffmpeg -v error -y -framerate ${FPS} -i ${seq} -c:v libsvtav1 -preset 4 -crf ${CRF} -pix_fmt yuv420p -g ${FPS * 4} -svtav1-params tune=0 -f avif -loop 0 ${avif}`.quiet();
  const pad = "pad=2000:668";   // x264 needs an even height
  await $`ffmpeg -v error -y -stream_loop 1 -framerate ${FPS} -i ${seq} -vf ${pad} -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -movflags +faststart ${mp4}`;
  let line = `${preset.padEnd(10)} ${n} frames (${T} s @ ${FPS} fps), seam diff ${seam}, rendered in ${((performance.now() - t0) / 1000).toFixed(0)} s | avif ${kb(avif)}`;
  if (args.includes("--webp")) {
    const webp = join(OUT, `${preset}.webp`);
    const frames = readdirSync(dir).filter((f) => f.endsWith(".png")).sort().map((f) => join(dir, f));
    await $`img2webp -loop 0 -lossy -q 82 -m 4 -d ${Math.round(1000 / FPS)} ${frames} -o ${webp}`.quiet();
    line += ` | webp ${kb(webp)}`;
  }
  if (args.includes("--publish") && PRESETS.length === 1) {
    copyFileSync(avif, join(import.meta.dir, "..", "..", "assets", "banner.avif"));
    line += " | published to assets/banner.avif";
  }
  console.log(line);
}
await browser.close();
server.stop(true);
}

// a comparison page: every rendered preset at the real profile-README width (846 css px)
const sizes = ["subtle", "balanced", "expressive"].map((p) => {
  try { return [p, (statSync(join(OUT, `${p}.avif`)).size / 1048576).toFixed(1)]; } catch { return null; }
}).filter(Boolean) as [string, string][];
writeFileSync(join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ambient banner: compare</title>
<style>
  :root{--bg:#0d1117;--fg:#f0f6fc;--muted:#9198a1;--border:#3d444d}
  :root.light{--bg:#fff;--fg:#1f2328;--muted:#59636e;--border:#d1d9e0}
  body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
  main{max-width:896px;margin:0 auto;padding:24px 16px 64px}
  header{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:8px}
  h1{font-size:20px;margin:0} button{font:inherit;color:var(--fg);background:transparent;border:1px solid var(--border);border-radius:6px;padding:4px 10px;cursor:pointer}
  p{color:var(--muted);margin:0 0 20px}
  section{border:1px solid var(--border);border-radius:6px;padding:16px 24px 20px;margin:0 0 20px}
  h2{font-size:15px;margin:0 0 10px;display:flex;justify-content:space-between} h2 span{color:var(--muted);font-weight:400}
  img{width:100%;display:block}
</style>
<main>
  <header><h1>Ambient banner: ${sizes.length} variants</h1><button onclick="document.documentElement.classList.toggle('light')">light / dark</button></header>
  <p>Each is a seamless ${T} s loop at ${FPS} fps, shown at the width GitHub gives a profile README (846 px). Loops start when each image loads, so they aren't in sync.</p>
  ${sizes.map(([p, mb]) => `<section><h2>${p[0].toUpperCase() + p.slice(1)} <span>animated AVIF · ${mb} MB</span></h2><img src="${p}.avif" alt="${p}"></section>`).join("\n  ")}
  <section><h2>Current README banner <span>cursor sweep · animated WebP</span></h2><img src="../../../assets/banner.webp" alt="current"></section>
</main>`);
console.log("compare → banner/preview/ambient/index.html");
