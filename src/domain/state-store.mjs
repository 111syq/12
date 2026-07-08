import { readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { STATE_PATH, ensureWorkspaceDirs } from "./paths.mjs";
import { makeSeedState } from "./seed.mjs";

export async function ensureState() {
  await ensureWorkspaceDirs();
  if (!existsSync(STATE_PATH)) {
    const seed = makeSeedState();
    await saveState(seed);
    return seed;
  }
  return readState();
}

export async function readState() {
  await ensureWorkspaceDirs();
  if (!existsSync(STATE_PATH)) return ensureState();
  const raw = await readFile(STATE_PATH, "utf-8");
  return JSON.parse(raw);
}

export async function saveState(state) {
  await ensureWorkspaceDirs();
  const tmpPath = `${STATE_PATH}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(state, null, 2)}\n`, "utf-8");
  await rename(tmpPath, STATE_PATH);
  return state;
}

export async function resetState() {
  const seed = makeSeedState();
  await saveState(seed);
  return seed;
}

export async function updateState(mutator) {
  const state = await ensureState();
  const result = await mutator(state);
  await saveState(state);
  return result ?? state;
}

export function nextId(prefix, list, field) {
  const max = list.reduce((value, item) => {
    const id = String(item[field] || "");
    const number = Number(id.replace(`${prefix}-`, ""));
    return Number.isFinite(number) ? Math.max(value, number) : value;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}
