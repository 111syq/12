import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { ROOT_DIR } from "../src/domain/paths.mjs";

async function collect(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", ".next", "outputs", "work", "data"].includes(entry.name)) await collect(path, files);
    } else if (/\.(mjs|js)$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

const files = await collect(ROOT_DIR);
const failures = [];
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf-8" });
  if (result.status !== 0) failures.push({ file, error: result.stderr || result.stdout });
}

if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  process.exit(1);
}
console.log(`Syntax/type surface check passed for ${files.length} JavaScript modules.`);
