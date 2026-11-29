// Frame-time check for the interactive page: a scripted pointer sweep driven by real rAF
// frames in headless Chromium (software rendering, so treat it as a worst case).
//   bun tools/bench.ts [width height dpr]     e.g.  bun tools/bench.ts 1440 900 2
import { chromium } from "playwright-core";
import { serve } from "./serve.ts";
const server = serve(0);
const url = `http://localhost:${server.port}/banner/`;
const [w, h, dpr] = [+(process.argv[2] ?? 1440), +(process.argv[3] ?? 900), +(process.argv[4] ?? 2)];
const browser = await chromium.launch({ args: ["--enable-gpu-rasterization", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
await page.goto(url); await page.waitForFunction(() => (window as any).banner);
await page.waitForTimeout(500);
const res = await page.evaluate(async () => {
  const b = (window as any).banner, el = b.el, r = el.getBoundingClientRect();
  const base = await new Promise<number>((res) => { const iv: number[] = []; let l = 0, i = 0; const f = (t: number) => { if (l) iv.push(t - l); l = t; if (++i < 60) requestAnimationFrame(f); else { iv.sort((a, c) => a - c); res(iv[30]); } }; requestAnimationFrame(f); });
  const out = await new Promise<any>((resolve) => {
    const iv: number[] = [], cost: number[] = []; let i = 0, last = 0;
    const origStep = b.step.bind(b), origDraw = b.draw.bind(b);
    b.draw = () => { const t0 = performance.now(); origDraw(); cost.push(performance.now() - t0); };
    function tick(t: number) {
      if (last) iv.push(t - last); last = t;
      const u = i / 180;
      el.dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + (0.13 + u * 0.78) * r.width, clientY: r.top + (0.32 + Math.sin(u * 12) * 0.035) * r.height, bubbles: true }));
      if (++i < 180) requestAnimationFrame(tick); else { iv.sort((a, c) => a - c); cost.sort((a, c) => a - c);
        resolve({ canvas: el.width + "x" + el.height, particles: b.n, frameMedian: +iv[iv.length >> 1].toFixed(1), frameP95: +iv[Math.floor(iv.length * .95)].toFixed(1), jsDrawMedian: +cost[cost.length >> 1].toFixed(2), jsDrawP95: +cost[Math.floor(cost.length * .95)].toFixed(2), maxAwake: Math.max(...[b.active]) }); }
    }
    requestAnimationFrame(tick);
  });
  return { idleFrameMedian: +base.toFixed(1), ...out };
});
console.log(JSON.stringify(res));
await browser.close();
server.stop(true);
