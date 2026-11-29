// Tiny static server for the repo (the interactive page needs http:// for its web fonts).
//   bun tools/serve.ts [port]   →  http://localhost:4173/banner/
import { join, normalize } from "node:path";

const ROOT = normalize(join(import.meta.dir, "..", ".."));

export function serve(port = 4173) {
  return Bun.serve({
    port,
    async fetch(req) {
      let path = decodeURIComponent(new URL(req.url).pathname);
      if (path.endsWith("/")) path += "index.html";
      const file = Bun.file(normalize(join(ROOT, path)));
      if (!normalize(join(ROOT, path)).startsWith(ROOT) || !(await file.exists()))
        return new Response("not found", { status: 404 });
      return new Response(file, { headers: { "cache-control": "no-store" } });
    },
  });
}

if (import.meta.main) {
  const s = serve(Number(process.argv[2] ?? 4173));
  console.log(`serving ${ROOT}\n  interactive banner → http://localhost:${s.port}/banner/`);
}
