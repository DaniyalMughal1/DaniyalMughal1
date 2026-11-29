// Preview the profile README the way github.com will show it, without pushing anything.
//
//   bun tools/preview.ts        → banner/preview/readme-{desktop,mobile}-{light,dark}.png
//                                 (+ readme-desktop-reduced-motion.png)
//
// 1. README.md goes through GitHub's own Markdown API (`gh api markdown`, same sanitizer as
//    github.com), so anything GitHub strips is stripped here too.
// 2. Relative image paths are rewritten the way GitHub rewrites them, but to this repo on disk.
// 3. The HTML sits in an approximation of the profile page: 296 px sidebar + README card on
//    desktop (content ≈ 846 px wide at a 1280 px window), one column on phones, Primer colours.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";
import { serve } from "./serve.ts";

const ROOT = join(import.meta.dir, "..", "..");
const OUT = join(ROOT, "banner", "preview");
mkdirSync(OUT, { recursive: true });

const html = await $`gh api markdown -f mode=gfm -f context=DaniyalMughal1/DaniyalMughal1 -F text=@${join(ROOT, "README.md")}`.text();
const body = html.replace(/(src|srcset)="(?!https?:|\/)([^"]+)"/g, '$1="/$2"');

const page = (theme: "light" | "dark") => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { ${theme === "light"
    ? "--bg:#ffffff;--fg:#1f2328;--muted:#59636e;--border:#d1d9e0;--link:#0969da;--canvas:#f6f8fa;--header:#f6f8fa;"
    : "--bg:#0d1117;--fg:#f0f6fc;--muted:#9198a1;--border:#3d444d;--link:#4493f8;--canvas:#010409;--header:#010409;"} }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg);
    font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif; }
  header { height: 64px; background: var(--header); border-bottom: 1px solid var(--border); }
  .wrap { max-width: 1280px; margin: 0 auto; padding: 24px 32px; display: flex; gap: 24px; }
  aside { width: 296px; flex: none; }
  .avatar { width: 296px; height: 296px; border-radius: 50%; background: var(--canvas); border: 1px solid var(--border); }
  aside h1 { font-size: 24px; margin: 16px 0 0; } aside p { color: var(--muted); margin: 0; font-size: 20px; font-weight: 300; }
  main { flex: 1; min-width: 0; }
  .card { border: 1px solid var(--border); border-radius: 6px; padding: 24px; }
  .card .title { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); margin-bottom: 16px; }
  .markdown-body { font-size: 16px; line-height: 1.5; word-wrap: break-word; }
  .markdown-body > *:first-child { margin-top: 0 !important; }
  .markdown-body p, .markdown-body ul { margin: 0 0 16px; }
  .markdown-body ul { padding-left: 2em; } .markdown-body li + li { margin-top: .25em; }
  .markdown-body h3 { font-size: 1.25em; font-weight: 600; line-height: 1.25; margin: 24px 0 16px; }
  .markdown-body a { color: var(--link); text-decoration: none; }
  .markdown-body sub { font-size: 75%; color: var(--fg); }
  .markdown-body img { max-width: 100%; box-sizing: content-box; background: var(--bg); }
  @media (max-width: 767px) {
    .wrap { display: block; padding: 16px; }
    aside { width: auto; display: flex; gap: 16px; align-items: center; margin-bottom: 16px; }
    .avatar { width: 64px; height: 64px; } aside h1 { font-size: 20px; margin: 0; } aside p { font-size: 16px; }
    .card { padding: 16px; }
  }
</style></head><body>
<header></header>
<div class="wrap">
  <aside><div class="avatar"></div><div><h1>Daniyal Mughal</h1><p>DaniyalMughal1</p></div></aside>
  <main><div class="card"><div class="title">DaniyalMughal1 / README.md</div>
    <article class="markdown-body">${body}</article></div></main>
</div></body></html>`;

const server = serve(0);
writeFileSync(join(OUT, "readme-light.html"), page("light"));
writeFileSync(join(OUT, "readme-dark.html"), page("dark"));
const browser = await chromium.launch();
const shots: [string, { width: number; height: number }, number][] = [
  ["desktop", { width: 1280, height: 900 }, 2],
  ["mobile", { width: 390, height: 844 }, 3],
];
for (const [name, viewport, dpr] of shots) {
  for (const theme of ["light", "dark"] as const) {
    const p = await browser.newPage({ viewport, deviceScaleFactor: dpr, colorScheme: theme });
    await p.goto(`http://localhost:${server.port}/banner/preview/readme-${theme}.html`);
    await p.waitForLoadState("networkidle");
    await p.screenshot({ path: join(OUT, `readme-${name}-${theme}.png`), fullPage: true });
    if (name === "desktop" && theme === "dark") {
      const banner = await p.evaluate(() => { const i = document.querySelector("article img") as HTMLImageElement; const r = i.getBoundingClientRect(); return { css: `${r.width.toFixed(0)}×${r.height.toFixed(0)}`, src: i.currentSrc.split("/").pop() }; });
      console.log("banner on desktop:", banner);
    }
    await p.close();
  }
}
const rm = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
await rm.goto(`http://localhost:${server.port}/banner/preview/readme-light.html`);
await rm.waitForLoadState("networkidle");
console.log("reduced motion picks:", await rm.evaluate(() => (document.querySelector("article img") as HTMLImageElement).currentSrc.split("/").pop()));
await rm.screenshot({ path: join(OUT, "readme-desktop-reduced-motion.png"), clip: { x: 0, y: 0, width: 1280, height: 600 } });
await browser.close();
server.stop(true);
console.log("previews → banner/preview/readme-*.png");
