// Renders the README assets from the same code as the interactive page.
//
//   bun tools/render.ts            → still + animated loop + contact sheet
//   bun tools/render.ts still      → only the resting frame
//   bun tools/render.ts --gif      → also write a GIF version of the loop (to preview/)
//
// Outputs (repo root):
//   assets/banner.png          lossless resting frame, 2000 × 667 (the master still)
//   assets/banner-still.webp   the same frame, WebP q92 (what reduced-motion visitors get)
//   assets/banner.webp         the animated loop, WebP (what everyone else gets)
//   banner/preview/            contact sheet, GIF (with --gif), first/last-frame check
//
// The loop moves an invisible pointer along PATH (design px, 2000 × 667) and steps the
// simulation at a fixed FPS with a seeded RNG, so the output is deterministic.
// Needs: bun, ffmpeg, img2webp + cwebp (libwebp), and the playwright-core Chromium
// (`bunx playwright-core install chromium-headless-shell` once on a new machine).
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { $ } from "bun";
import { serve } from "./serve.ts";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(ROOT, "assets");
const PREVIEW = join(ROOT, "banner", "preview");
const args = process.argv.slice(2);
const onlyStill = args.includes("still");
const wantGif = args.includes("--gif");

export const FPS = 25;
export const TIMELINE = {
  holdStart: 1.2, // resting frame before the pointer arrives (s)
  sweep: 5.6,     // pointer travel across the name (s)
  holdEnd: 2.0,   // last disturbance heals, then rest; the loop restarts on an identical frame
};
// pointer waypoints (design px): in from the left, a gentle wave through the upper half of
// the letters, out past the "l". Catmull-Rom through these, eased at both ends.
export const PATH: [number, number][] = [
  [250, 214], [380, 196], [520, 232], [660, 206], [800, 240], [930, 214],
  [1060, 190], [1190, 224], [1320, 204], [1450, 236], [1580, 206], [1700, 196], [1860, 214],
];
export const WEBP_QUALITY = 90;

const kb = (f: string) => `${(statSync(f).size / 1024).toFixed(0)} KB`;
const png = (dataUrl: string) => Buffer.from(dataUrl.split(",")[1], "base64");

async function main() {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(PREVIEW, { recursive: true });
  const server = serve(0);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 2000, height: 667 }, deviceScaleFactor: 1 });
  page.on("console", (m) => m.type() === "error" && console.error("[page]", m.text()));
  page.on("pageerror", (e) => console.error("[page]", e.message));
  await page.goto(`http://localhost:${server.port}/banner/tools/capture.html?scale=1`);
  await page.evaluate(() => (window as any).HB_READY);

  // 1. still
  const stillPng = join(OUT, "banner.png");
  writeFileSync(stillPng, png(await page.evaluate(() => { (window as any).banner.drawRest(); return (window as any).snap(); })));
  await $`ffmpeg -v error -y -i ${stillPng} -compression_level 100 ${stillPng}.tmp.png`.quiet();
  await $`mv ${stillPng}.tmp.png ${stillPng}`.quiet();
  await $`cwebp -quiet -q 92 -m 6 -sharp_yuv ${stillPng} -o ${join(OUT, "banner-still.webp")}`;
  console.log("still  →", "assets/banner.png", kb(stillPng), "| assets/banner-still.webp", kb(join(OUT, "banner-still.webp")));

  if (!onlyStill) {
    // 2. frames
    const dir = process.env.FRAMES_DIR ?? join(tmpdir(), "hb-frames");
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    const n: number = await page.evaluate(
      ({ fps, tl, path }) => (window as any).planLoop(fps, tl, path), { fps: FPS, tl: TIMELINE, path: PATH });
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const url: string = await page.evaluate((i) => (window as any).loopFrame(i), i);
      writeFileSync(join(dir, `f${String(i).padStart(4, "0")}.png`), png(url));
    }
    console.log(`frames → ${n} @ ${FPS} fps (${(n / FPS).toFixed(1)} s loop) in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    const frames = readdirSync(dir).filter((f) => f.endsWith(".png")).sort().map((f) => join(dir, f));

    // seamless loop check: last frame must equal the first
    const same = (await $`cmp -s ${frames[0]} ${frames[frames.length - 1]}`.nothrow()).exitCode === 0;
    console.log(same ? "loop   → first and last frames are identical" : "loop   → WARNING: last frame differs from the first");

    // 3. animated WebP: the encoder stores only the rectangle that changed in each frame
    const webp = join(OUT, "banner.webp");
    await $`img2webp -loop 0 -lossy -q ${WEBP_QUALITY} -m 6 -d ${Math.round(1000 / FPS)} ${frames} -o ${webp}`.quiet();
    console.log("webp   →", "assets/banner.webp", kb(webp));

    // 4. optional GIF (256 colours; the duotone survives well, the sunset dithers a little)
    if (wantGif) {
      const gif = join(PREVIEW, "banner.gif"), pal = join(dir, "pal.png");
      await $`ffmpeg -v error -y -framerate ${FPS} -i ${join(dir, "f%04d.png")} -vf palettegen=max_colors=256:stats_mode=full ${pal}`;
      await $`ffmpeg -v error -y -framerate ${FPS} -i ${join(dir, "f%04d.png")} -i ${pal} -lavfi paletteuse=dither=sierra2_4a:diff_mode=rectangle -loop 0 ${gif}`;
      console.log("gif    →", "banner/preview/banner.gif", kb(gif));
    }

    // 5. contact sheet of the sweep (every 8th frame through the active part)
    const pick = frames.filter((_, i) => i >= TIMELINE.holdStart * FPS - 4 && i % 8 === 0).slice(0, 24);
    await $`ffmpeg -v error -y ${pick.flatMap((f) => ["-i", f])} -filter_complex ${
      pick.map((_, i) => `[${i}:v]crop=1600:300:200:100,scale=800:-1[v${i}]`).join(";") + ";" +
      pick.map((_, i) => `[v${i}]`).join("") + `xstack=inputs=${pick.length}:layout=${
        pick.map((_, i) => `${(i % 2) * 800}_${Math.floor(i / 2) * 150}`).join("|")}`} ${join(PREVIEW, "loop-sheet.png")}`;
    console.log("sheet  → banner/preview/loop-sheet.png");
  }
  await browser.close();
  server.stop(true);
}

if (import.meta.main) await main();
