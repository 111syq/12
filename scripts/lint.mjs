import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { ROOT_DIR } from "../src/domain/paths.mjs";

async function collect(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", "outputs", "work", "data"].includes(entry.name)) await collect(path, files);
    } else if (/\.(mjs|js|css|html)$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

const requiredFiles = [
  "src/agent-core/intent-router.mjs",
  "src/agent-core/planner.mjs",
  "src/agent-core/orchestrator.mjs",
  "src/domain/gap-engine.mjs",
  "src/domain/qc-engine.mjs",
  "src/web/app.js",
  "src/web/styles.css"
];

const errors = [];
for (const rel of requiredFiles) {
  try {
    await readFile(join(ROOT_DIR, rel), "utf-8");
  } catch {
    errors.push(`Missing required file ${rel}`);
  }
}

const files = await collect(ROOT_DIR);
for (const file of files) {
  const text = await readFile(file, "utf-8");
  if (text.includes("\t")) errors.push(`${file}: tab character found`);
  if (/setTimeout\s*\(/.test(text) && file.endsWith("app.js")) errors.push(`${file}: UI may not fake progress with setTimeout`);
  if (/alert\s*\(/.test(text)) errors.push(`${file}: alert-only interactions are not allowed`);
  if (text.length && !text.endsWith("\n")) errors.push(`${file}: missing trailing newline`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Lint passed for ${files.length} source files.`);
