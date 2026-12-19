import { openTopBar, openWorkspaceOptions } from "./lib/topbar.mjs";
/* 全局搜索走查：索引跨域投影、键盘呼出、结果筛选与深链导航。 */
import { fail, launchVerifyBrowser } from "./lib/browser.mjs";
import { definition as markets } from "../apps/market-board/src/app-definition.ts";

const base = process.env.BASE_URL ?? "http://localhost:5199/studio";

const browser = await launchVerifyBrowser("studio");
const page = browser.pages()[0] ?? (await browser.newPage());
page.on("pageerror", (error) => fail(`pageerror: ${error.message}`));

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(1_500);
await openTopBar(page);
await page.getByRole("button", { name: "打开全局搜索" }).waitFor();

await page.getByRole("button", { name: "打开全局搜索" }).click();
const input = page.getByRole("textbox", { name: "全局搜索" });
await input.fill(markets.title);
await page.getByRole("option", { name: new RegExp(markets.title) }).waitFor();
await page.getByRole("option", { name: new RegExp(markets.title) }).click();
await page.waitForURL(/\/markets/u);

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
await openTopBar(page);
await page.getByRole("button", { name: "打开全局搜索" }).click();
await input.fill("贵州茅台");
await page.getByRole("option", { name: /贵州茅台/u }).waitFor();
await page.getByRole("tab", { name: /市场/u }).click();
await page.getByRole("option", { name: /贵州茅台/u }).waitFor();
await page.getByRole("option", { name: /贵州茅台/u }).click();
await page.waitForURL(/\/markets\?instrument=/u);
await page.locator(".ma-stock-detail[open]").waitFor();
await page.keyboard.press("Escape");
await page.locator(".ma-stock-detail[open]").waitFor({ state: "hidden" });

// Visit Reader once so its hydrated publication projection is available to
// the shared index, then verify a section result carries a deep-link locator.
await openWorkspaceOptions(page);
await page.getByRole("button", { name: "打开命令面板" }).click();
await page.getByPlaceholder("输入命令…").fill("打开 Reader Studio");
await page.getByRole("button", { name: /打开 阅读器/u }).click();
await page.waitForURL(/\/reader(?:\?|$)/u);
await page.getByLabel("阅读内容").waitFor();
// The last active book can come from a previous check, and the library is
// collapsed in focused mode. Verify the indexed fixture in the library.
const openLibrary = page.getByRole("button", { name: "打开书库", exact: true });
if (await openLibrary.isVisible()) await openLibrary.click();
await page.getByRole("button", { name: "书库操作", exact: true }).click();
await page.getByRole("menuitem", { name: "阅读示例", exact: true }).click();
await page.locator(".reader-toolbar-title", { hasText: "把时间还给阅读" }).waitFor();
await page.waitForTimeout(1_200);
await openWorkspaceOptions(page);
await page.getByRole("button", { name: "打开命令面板" }).click();
await page.getByPlaceholder("输入命令…").fill("打开 Studio 工作台");
await page.getByRole("button", { name: /打开 计算工作台/u }).click();
await page.waitForURL(/\/studio(?:\?|$)/u);
await openTopBar(page);
await page.getByRole("button", { name: "打开全局搜索" }).click();
await input.fill("轻量的内核");
await page.getByRole("option", { name: /轻量的内核/u }).waitFor();
await page.getByRole("option", { name: /轻量的内核/u }).click();
await page.waitForURL(/\/reader\?book=.*section=/u);
await page.locator(".reader-studio").getByText("第一章 · 轻量的内核").first().waitFor();

await browser.close();
console.log(
  process.exitCode ? "global search verification FAILED" : "global search verification PASSED",
);
