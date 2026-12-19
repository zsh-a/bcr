import { openTopBar } from "./lib/topbar.mjs";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const origin = new URL(process.env.BASE_URL ?? "http://127.0.0.1:5199").origin;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const quote = "重复选段 é😀";
const selectQuote = async (name = "加入资料集合", occurrence = -1) => {
  await page
    .locator(".reader-prose")
    .first()
    .evaluate(
      (prose, { quote, occurrence }) => {
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        const matches = [];
        let node;
        while ((node = walker.nextNode())) {
          const index = node.textContent.indexOf(quote);
          if (index >= 0) matches.push({ node, index });
        }
        const target = matches.at(occurrence);
        if (!target) throw new Error("selection fixture not rendered");
        const range = document.createRange();
        range.setStart(target.node, target.index);
        range.setEnd(target.node, target.index + quote.length);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      },
      { quote, occurrence },
    );
  await page.getByRole("button", { name, exact: true }).click();
};
try {
  await page.goto(`${origin}/reader`);
  await page.getByLabel("导入阅读文件").setInputFiles({
    name: "capture.html",
    mimeType: "text/html",
    buffer: Buffer.from(
      `<html><head><title>Direct capture</title></head><body><p>第一处。${quote}。前段结束。</p><p>分隔正文。</p><p>第二处。${quote}。后段结束。</p></body></html>`,
    ),
  });
  await page.getByText("导入完成", { exact: true }).waitFor();
  await selectQuote();
  await page.getByLabel("集合名称", { exact: true }).fill("阅读现场");
  await page.getByLabel("摘录笔记", { exact: true }).fill("保存第二处，稍后核对");
  await page.evaluate(() => {
    const write = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (...args) {
      if (this.name === "meta.db")
        return Promise.reject(new DOMException("collection storage full", "QuotaExceededError"));
      return write.apply(this, args);
    };
    window.restoreCaptureWrites = () => {
      FileSystemFileHandle.prototype.createWritable = write;
    };
  });
  await page.getByRole("button", { name: "保存到集合", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "collection storage full" }).waitFor();
  assert.equal(
    await page.getByLabel("摘录笔记", { exact: true }).inputValue(),
    "保存第二处，稍后核对",
  );
  await page.evaluate(() => window.restoreCaptureWrites());
  await page.getByRole("button", { name: "保存到集合", exact: true }).click();
  // A failed SQLite flush may have updated the live DB before rejecting.
  // Retrying must durably commit that same excerpt, with either acknowledgement.
  await page.getByRole("dialog", { name: "保存选段", exact: true }).waitFor({ state: "hidden" });
  await page.getByText(/^(已加入资料集合|此选段已在集合中，已有笔记保留。)$/u).waitFor();
  await selectQuote();
  await page.getByRole("button", { name: "保存到集合", exact: true }).click();
  await page.getByRole("dialog", { name: "保存选段", exact: true }).waitFor({ state: "hidden" });
  await page.getByText("此选段已在集合中，已有笔记保留。", { exact: true }).waitFor();
  await page.reload();
  await page.locator(".reader-workspace").waitFor();
  await openTopBar(page);
  await page.getByRole("button", { name: "打开全局搜索", exact: true }).click();
  await page.getByRole("button", { name: /资料集合 ·/u }).click();
  assert.equal(await page.locator('[aria-label="集合摘录"] article').count(), 1);
  assert.equal(
    await page.getByRole("textbox", { name: /^笔记：/u }).inputValue(),
    "保存第二处，稍后核对",
  );
  await page.getByRole("button", { name: "回到原文", exact: true }).click();
  await page.waitForURL(/cite=/u);
  const citation = JSON.parse(new URL(page.url()).searchParams.get("cite"));
  assert(citation.start > 20, "citation resolved to the first repeated passage");
  await page.locator('[data-reader-search-match="true"]').first().waitFor();
  assert.equal(
    await page.locator('[data-reader-search-match="true"]').first().textContent(),
    quote,
  );
  const focused = page.locator('[data-reader-search-match="true"]');
  assert.equal(await focused.count(), 1);
  assert.match(await focused.evaluate((mark) => mark.closest("p").textContent), /^第二处/u);
  assert.equal(await page.locator(".reader-search-results:visible").count(), 0);
  await selectQuote("标记");
  await page.getByRole("button", { name: "薄荷标记" }).click();
  const marked = () =>
    page.waitForFunction((text) => {
      const ranges = Array.from(CSS.highlights.get("reader-mint") ?? []);
      const last = Array.from(document.querySelectorAll(".reader-prose p")).find((p) =>
        p.textContent.startsWith("第二处。"),
      );
      return (
        ranges.length === 1 &&
        ranges[0] instanceof Range &&
        ranges[0].toString() === text &&
        last &&
        ranges[0].intersectsNode(last)
      );
    }, quote);
  await marked();
  await page.reload();
  await marked();
  await page.setViewportSize({ width: 375, height: 812 });
  await selectQuote("摘录到知识库");
  await mkdir("scripts/shots", { recursive: true });
  await page.screenshot({
    path: "scripts/shots/reader-capture-mobile.png",
    animations: "disabled",
  });
  const sheet = await page.locator(".reader-capture-sheet").boundingBox();
  assert(
    sheet && sheet.width > 300 && sheet.x >= 0 && sheet.y >= 0 && sheet.y + sheet.height <= 812,
    "capture sheet escaped the mobile viewport",
  );
  assert(await page.getByRole("button", { name: "保存到知识库", exact: true }).isVisible());
  await page.getByLabel("摘录笔记", { exact: true }).fill("选中第二处，直接记录");
  await page.getByLabel("摘录笔记", { exact: true }).press("Control+Enter");
  const receipt = page.locator(".reader-receipt");
  await receipt.waitFor();
  assert.equal(new URL(page.url()).pathname, "/reader");
  await selectQuote("摘录到知识库");
  const destination = page.getByLabel("摘录目标笔记");
  await page.waitForFunction(() => document.querySelector('[aria-label="摘录目标笔记"]')?.value);
  const target = await destination.inputValue();
  await destination.selectOption("");
  const newTitle = page.locator(".reader-capture-sheet").getByLabel("笔记标题");
  await newTitle.fill("独立摘录草稿");
  await destination.selectOption(target);
  await destination.selectOption("");
  assert.equal(await newTitle.inputValue(), "独立摘录草稿");
  await destination.selectOption(target);
  await page.getByLabel("摘录笔记", { exact: true }).fill("撤销这一条");
  await page.getByRole("button", { name: "保存到知识库" }).click();
  await receipt.getByText("撤销").click();
  await page.getByText("已撤销摘录", { exact: true }).waitFor();
  await selectQuote("摘录到知识库");
  await page.waitForFunction(
    (id) => document.querySelector('[aria-label="摘录目标笔记"]')?.value === id,
    target,
  );
  await page.getByLabel("摘录笔记", { exact: true }).fill("第二条记录");
  await page.getByRole("button", { name: "保存到知识库" }).click();
  await receipt.getByText("查看").click();
  await page.waitForURL(/knowledge\?note=/);
  assert.equal(new URL(page.url()).searchParams.get("note"), target);
  await page.reload();
  await page.locator(".knowledge-citations a").waitFor();
  const body = await page.locator(".cm-content").first().innerText();
  assert(
    body.includes("第二条记录") &&
      body.includes("选中第二处，直接记录") &&
      !body.includes("撤销这一条"),
  );
  assert(!body.includes(quote + "。"), "body must contain only the selected text");
  const link = await page.locator(".knowledge-citations a").boundingBox();
  assert(link && link.y >= 0 && link.y + link.height < 812 && link.x + link.width <= 375);
  await page.locator(".knowledge-citations summary").first().click();
  assert.equal(await page.locator(".knowledge-citations blockquote").first().textContent(), quote);
  await page.locator(".knowledge-citations a").first().click();
  await page.waitForURL(/reader\?.*cite=/);
  await page.locator('[data-reader-search-match="true"]').first().waitFor();
  assert.deepEqual(JSON.parse(new URL(page.url()).searchParams.get("cite")), citation);
  await selectQuote("摘录到知识库");
  await page.waitForFunction(
    (id) => document.querySelector('[aria-label="摘录目标笔记"]')?.value === id,
    target,
  );
  await destination.selectOption("");
  await page.getByRole("button", { name: "保存到知识库" }).click();
  await receipt.getByText("查看").click();
  await page.waitForURL(/knowledge\?note=/);
  assert.notEqual(new URL(page.url()).searchParams.get("note"), target);
  assert.equal(await page.locator(".knowledge-content").evaluate((el) => el.scrollTop), 0);
  assert.equal(await page.locator(".knowledge-source").count(), 1);
  // Both occurrences have identical text. A batch must retain their distinct anchors.
  await page.getByRole("link", { name: "回到原文" }).first().click();
  await page.locator(".reader-prose mark.is-current").first().waitFor();
  await page.setViewportSize({ width: 1280, height: 900 });
  await selectQuote("标记", 0);
  await page.getByRole("button", { name: "琥珀标记" }).click();
  await page.getByRole("button", { name: "打开阅读目录" }).click();
  await page.getByRole("tab", { name: /笔记/u }).click();
  await page.getByRole("button", { name: "多选摘录" }).click();
  const choices = page.getByRole("checkbox", { name: /选择摘录/u });
  assert.equal(await choices.count(), 2);
  await choices.last().check();
  await choices.first().check();
  await page.getByRole("button", { name: "保存到知识库 · 2" }).click();
  await page.waitForFunction(() => document.querySelector('[aria-label="摘录目标笔记"]')?.value);
  await destination.selectOption("");
  await page.getByRole("button", { name: "保存到知识库" }).click();
  await receipt.getByText("查看").click();
  await page.getByRole("button", { name: "查看全部来源 · 2" }).click();
  // Knowledge shows the most recently appended source first.
  const sources = page.locator(".knowledge-citations a");
  await sources.nth(1).waitFor({ state: "attached" });
  const starts = await sources.evaluateAll((links) =>
    links.map((link) => JSON.parse(new URL(link.href).searchParams.get("cite")).start),
  );
  assert.equal(starts.length, 2);
  assert(starts[1] < starts[0]);
  assert.equal(starts[0], citation.start);
  assert.deepEqual(errors, []);
  console.log(
    "Reader capture PASSED: second occurrence, collection creation, highlight, append, undo, refresh, source return, independent note, mobile sheet",
  );
} catch (error) {
  await mkdir("scripts/shots", { recursive: true });
  await page
    .screenshot({ path: "scripts/shots/reader-capture-failure.png", timeout: 5000 })
    .catch(() => undefined);
  throw error;
} finally {
  await browser.close();
}
