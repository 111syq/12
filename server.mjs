import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, createReadStream } from "node:fs";
import { extname, join, normalize } from "node:path";
import { handleApi } from "./src/server/api.mjs";
import { OUTPUTS_DIR, ROOT_DIR, WEB_DIR, ensureWorkspaceDirs } from "./src/domain/paths.mjs";
import { ensureState } from "./src/domain/state-store.mjs";

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".zip": "application/zip"
};

await ensureWorkspaceDirs();
await ensureState();

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload, null, 2));
}

function safeJoin(root, requestPath) {
  const cleanPath = normalize(requestPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = join(root, cleanPath);
  if (!fullPath.startsWith(root)) return null;
  return fullPath;
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/api/artifacts") {
    const relPath = url.searchParams.get("path");
    if (!relPath) return sendJson(res, 400, { error: "Missing artifact path" });
    const artifactPath = safeJoin(OUTPUTS_DIR, relPath);
    if (!artifactPath || !existsSync(artifactPath)) {
      return sendJson(res, 404, { error: "Artifact not found" });
    }
    res.writeHead(200, {
      "content-type": mimeTypes[extname(artifactPath)] || "application/octet-stream",
      "content-disposition": `attachment; filename="${encodeURIComponent(relPath.split("/").pop() || "artifact")}"`
    });
    createReadStream(artifactPath).pipe(res);
    return;
  }

  let filePath = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (filePath.startsWith("outputs/")) {
    const outputPath = safeJoin(ROOT_DIR, filePath);
    if (outputPath && existsSync(outputPath)) {
      res.writeHead(200, { "content-type": mimeTypes[extname(outputPath)] || "application/octet-stream" });
      createReadStream(outputPath).pipe(res);
      return;
    }
  }

  const staticPath = safeJoin(WEB_DIR, filePath);
  if (!staticPath || !existsSync(staticPath)) {
    filePath = "index.html";
  }

  const fallbackPath = safeJoin(WEB_DIR, filePath);
  if (!fallbackPath || !existsSync(fallbackPath)) {
    return sendJson(res, 404, { error: "Not found" });
  }

  const data = await readFile(fallbackPath);
  res.writeHead(200, {
    "content-type": mimeTypes[extname(fallbackPath)] || "application/octet-stream",
    "cache-control": "no-store"
  });
  res.end(data);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/artifacts") {
      await handleApi(req, res);
      return;
    }
    await serveStatic(req, res);
  } catch (error) {
    sendJson(res, 500, {
      error: "Internal server error",
      detail: error instanceof Error ? error.message : String(error)
    });
  }
});

server.listen(port, host, () => {
  console.log(`Regulatory internalization agent platform running at http://${host}:${port}`);
});
