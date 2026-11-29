// Screen recording of the interactive page with a real (synthetic) mouse.
//
//   bun tools/record.ts   → banner/preview/interactive-demo.mp4
//
// Drives index.html in headless Chromium: real pointer events go through the same code path
// as a visitor's mouse. The page clock is frozen and advanced 1/60 s per frame, so the
// recording is smooth and repeatable no matter how long each screenshot takes. A small arrow
// is drawn where the pointer is (headless screenshots have no cursor).
import { chromium } from "playwright-core";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { $ } from "bun";
import { serve } from "./serve.ts";

const OUT = join(import.meta.dir, "..", "preview");
const FPS = 60, W = 1440, H = 560;
mkdirSync(OUT, { recursive: true });
const dir = join(tmpdir(), "hb-record"); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);

const server = serve(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.clock.install();
await page.goto(`http://localhost:${server.port}/banner/`);
await page.clock.runFor(100);
await page.waitForFunction(() => (window as any).banner);
await page.addStyleTag({ content: "figcaption{visibility:hidden}" });
await page.evaluate(() => {
  const c = document.createElement("div");
  c.id = "fake-cursor";
  c.innerHTML = `<svg width="20" height="26" viewBox="0 0 20 26"><path d="M1 1 L1 20 L6 15.5 L9.5 23.5 L12.5 22.2 L9 14.4 L15.5 14.4 Z" fill="#fff" stroke="#000" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
  Object.assign(c.style, { position: "fixed", left: "-50px", top: "-50px", pointerEvents: "none", zIndex: "9", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" });
  document.body.appendChild(c);
});
const box = (await page.locator("canvas").boundingBox())!;
const toPage = (x: number, y: number) => ({ x: box.x + (x / 2000) * box.width, y: box.y + (y / 667) * box.height });

// a hand-like path in design px: settle, wander across "Daniyal", a quick flick through
// "Mughal", rest on a letter (it rebuilds underneath), leave, and let everything heal
type Key = [number, number, number];   // [seconds, x, y]
const keys: Key[] = [
  [0.0, 140, 470], [0.6, 230, 330], [1.2, 330, 215], [2.0, 470, 245], [2.7, 600, 200],
  [3.3, 760, 238], [3.9, 930, 212], [4.3, 1020, 205], [4.75, 1250, 230], [5.15, 1540, 205],
  [5.5, 1700, 228], [6.2, 1600, 210], [6.6, 1560, 214], [8.4, 1560, 214], [9.0, 1880, 120],
  [10.6, 1880, 120],
];
const at = (t: number) => {
  let i = 0; while (i < keys.length - 2 && keys[i + 1][0] < t) i++;
  const [t0, x0, y0] = keys[i], [t1, x1, y1] = keys[i + 1];
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), e = u * u * (3 - 2 * u);
  return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e];
};
const total = keys[keys.length - 1][0], n = Math.round(total * FPS);
for (let i = 0; i < n; i++) {
  const [dx, dy] = at(i / FPS), p = toPage(dx, dy);
  await page.mouse.move(p.x, p.y);
  await page.evaluate(({ x, y }) => { const c = document.getElementById("fake-cursor")!; c.style.left = x + "px"; c.style.top = y + "px"; }, p);
  await page.clock.runFor(1000 / FPS);
  writeFileSync(join(dir, `f${String(i).padStart(4, "0")}.png`), await page.screenshot({ clip: box }));
}
await browser.close();
server.stop(true);
const out = join(OUT, "interactive-demo.mp4");
const even = "crop=trunc(iw/2)*2:trunc(ih/2)*2";   // x264 needs even dimensions
await $`ffmpeg -v error -y -framerate ${FPS} -i ${join(dir, "f%04d.png")} -vf ${even} -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart ${out}`;
console.log(`recording → banner/preview/interactive-demo.mp4 (${n} frames, ${total.toFixed(1)} s)`);
