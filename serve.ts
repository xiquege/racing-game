// Sunset Ridge GP — tiny local static file server.
//
// Serves the entry directory over HTTP so the game can be played from a
// browser. Dependency-free, Node 22 standard library only.
//
//   node serve.ts            # serves http://localhost:8080
//   PORT=3000 node serve.ts  # or pick your own port

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// The folder this file lives in — the entry root — is what gets served.
const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const PORT = Number(process.env.PORT ?? 8080);

// Content types for the file kinds this entry actually ships. Anything
// else falls back to a generic binary type rather than guessing wrong.
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const server = createServer(async (req, res) => {
  try {
    // Strip any query string and decode percent-escapes. The bare root
    // redirects to the game itself; a path ending in "/" serves that
    // folder's index page.
    const rawPath = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (rawPath === "/") {
      res.writeHead(302, { Location: "/game/" });
      res.end();
      return;
    }
    let relPath = rawPath.replace(/^\/+/, "");
    if (relPath.endsWith("/")) relPath += "index.html";

    // Reject anything that would escape the served root: ".." segments,
    // absolute paths, and anything resolving outside ROOT.
    const target = resolve(ROOT, relPath);
    if (target !== ROOT && !target.startsWith(ROOT + sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden\n");
      return;
    }

    const body = await readFile(target);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": body.length,
    });
    res.end(body);
  } catch (err) {
    // A missing file (or a directory) is a plain 404; anything else is a 500.
    const code = (err as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 500;
    res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(code === 404 ? "Not found\n" : "Server error\n");
  }
});

server.listen(PORT, () => {
  console.log(`Serving Sunset Ridge GP at http://localhost:${PORT}/`);
});
