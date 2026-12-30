// Podgląd strony bez Firebase: node tests/podglad.mjs → http://localhost:4173
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  const path = normalize(pathname === "/" ? "/index.html" : pathname);
  const file = path === normalize("/firebase.js") ? join(here, "atrapa-firebase.js") : join(here, "..", "public", path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": `${TYPES[extname(file)] ?? "application/octet-stream"}; charset=utf-8`, "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Nie ma takiego pliku");
  }
}).listen(4173, "127.0.0.1", () => console.log("http://localhost:4173"));
