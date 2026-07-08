import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = resolve(here, "../..");
export const SRC_DIR = join(ROOT_DIR, "src");
export const WEB_DIR = join(SRC_DIR, "web");
export const DATA_DIR = join(ROOT_DIR, "data");
export const OUTPUTS_DIR = join(ROOT_DIR, "outputs");
export const WORK_DIR = join(ROOT_DIR, "work");
export const STATE_PATH = join(DATA_DIR, "state.json");
export const BUILD_REPORT_PATH = join(OUTPUTS_DIR, "build-report.json");

export async function ensureWorkspaceDirs() {
  await Promise.all([
    mkdir(DATA_DIR, { recursive: true }),
    mkdir(OUTPUTS_DIR, { recursive: true }),
    mkdir(WORK_DIR, { recursive: true }),
    mkdir(WEB_DIR, { recursive: true })
  ]);
}
