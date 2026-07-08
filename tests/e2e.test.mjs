import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { OUTPUTS_DIR } from "../src/domain/paths.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const port = Number(process.env.E2E_PORT || 4175);
const baseUrl = `http://localhost:${port}`;
const screenshotsDir = join(OUTPUTS_DIR, "screenshots");

async function waitForServer(child) {
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString();
  });
  for (let i = 0; i < 60; i += 1) {
    if (buffer.includes("Regulatory internalization agent platform running")) return;
    await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
  }
  throw new Error("Server did not start");
}

async function main() {
  await mkdir(screenshotsDir, { recursive: true });
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  await waitForServer(child);
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await chromium.launch({
    headless: true,
    executablePath: existsSync(chromePath) ? chromePath : undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.request.post(`${baseUrl}/api/dev/reset`);
  await page.reload({ waitUntil: "networkidle" });
  await page.screenshot({ path: join(screenshotsDir, "home-1366x768.png"), fullPage: true });
  await assertVisible(page, "开始监管分析");
  await assertVisible(page, "外规中心");
  await assertVisible(page, "监管内化");

  await page.getByPlaceholder("请输入监管文件名称").fill("扫描最近七天的监管新规");
  await page.getByRole("button", { name: "发送" }).click();
  await page.waitForLoadState("networkidle");
  await page.waitForURL(/\/agent\/session\//);
  await assertVisible(page, "监管智能体工作台");
  await assertVisible(page, "当前为静态演示模式");
  await assertVisible(page, "受影响内部制度");

  await page.goto(`${baseUrl}/workspace/regulations`, { waitUntil: "networkidle" });
  await assertVisible(page, "人民银行令");
  await page.locator(".context-agent textarea").first().fill("这份文件有哪些强制性条款？");
  await page.locator(".context-agent button[data-action='send-message']").first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForURL(/\/agent\/session\//);
  await assertVisible(page, "监管智能体工作台");
  await assertVisible(page, "引用依据");
  await page.goto(`${baseUrl}/workspace/regulations`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "详情" }).first().click();
  await assertVisible(page, "条款列表与监管义务");
  await page.screenshot({ path: join(screenshotsDir, "regulation-detail-1366x768.png"), fullPage: true });

  await page.goto(`${baseUrl}/workspace/policies`, { waitUntil: "networkidle" });
  await page.locator(".context-agent textarea").first().fill("这项制度覆盖哪些外规？");
  await page.locator(".context-agent button[data-action='send-message']").first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForURL(/\/agent\/session\//);
  await assertVisible(page, "映射");

  await page.goto(`${baseUrl}/workspace/internalization`, { waitUntil: "networkidle" });
  await page.locator(".context-agent textarea").first().fill("为什么当前需要人工复核？");
  await page.locator(".context-agent button[data-action='send-message']").first().click();
  await page.waitForLoadState("networkidle");
  await page.waitForURL(/\/agent\/session\//);
  await assertVisible(page, "待复核");

  await page.goto(`${baseUrl}/workspace/review`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "批量确认映射" }).click();
  await page.waitForLoadState("networkidle");

  await page.goto(`${baseUrl}/workspace/internalization`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "下载报告" }).click();
  await page.waitForLoadState("networkidle");
  await assertVisible(page, "delivery_bundle.zip");
  await page.screenshot({ path: join(screenshotsDir, "delivery-1366x768.png"), fullPage: true });

  for (const [width, height] of [[1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.screenshot({ path: join(screenshotsDir, `home-${width}x${height}.png`), fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, `${width}x${height} has horizontal overflow`);
  }

  assert.deepEqual(consoleErrors, []);
  await browser.close();
  child.kill("SIGTERM");
  await once(child, "exit");
  console.log(`E2E passed. Screenshots saved to ${screenshotsDir}`);
}

async function assertVisible(page, text) {
  await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout: 6000 });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
