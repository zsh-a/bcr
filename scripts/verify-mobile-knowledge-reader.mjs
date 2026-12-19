import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { startPwaServer } from "./lib/pwa-server.mjs";

const server = process.env.BCR_MOBILE_PWA === "1" ? await startPwaServer() : null;
const origin = server?.origin ?? new URL(process.env.BASE_URL ?? "http://localhost:5199").origin;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const button = (name) => page.getByRole("button", { name, exact: true });
const shots = new URL("./shots/", import.meta.url);
await mkdir(shots, { recursive: true });

async function modalFocus(dialog, typing = false) {
  assert(await dialog.evaluate((element) => element.matches(":modal")));
  assert(await dialog.evaluate((element) => element.contains(document.activeElement)));
  if (!typing)
    assert(
      await page.evaluate(() => !document.activeElement.matches("input, textarea")),
      "opening navigation must not summon the keyboard",
    );
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    assert(
      await dialog.evaluate((element) => element.contains(document.activeElement)),
      "focus escaped the modal",
    );
  }
}
async function noOverflow() {
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "page overflows horizontally",
  );
  for (const dialog of await page.locator("dialog[open]").all()) {
    const bounds = await dialog.boundingBox();
    assert(
      bounds.x >= -1 && bounds.x + bounds.width <= page.viewportSize().width + 1,
      "dialog exceeds the viewport",
    );
  }
}
async function touchTarget(control) {
  const box = await control.boundingBox();
  assert(
    box && box.width >= 44 && box.height >= 44,
    `small touch target: ${await control.getAttribute("aria-label")}`,
  );
}
// Exercise visual-viewport events independently from layout resizing. This models
// keyboard occlusion; device keyboard behavior still needs a physical-device check.
async function keyboardViewport(height) {
  await page.evaluate((value) => {
    Object.defineProperty(visualViewport, "height", { configurable: true, get: () => value });
    visualViewport.dispatchEvent(new Event("resize"));
  }, height);
}
async function fitsKeyboard(surface, height) {
  await keyboardViewport(height);
  const box = await surface.boundingBox();
  assert(box.y >= 0 && box.y + box.height <= height + 1, "modal controls sit behind the keyboard");
  await keyboardViewport(page.viewportSize().height);
}

try {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${origin}${server ? "/notes/knowledge/" : "/knowledge"}`);
  await button("写第一篇笔记").click();
  const title = page.getByLabel("笔记标题", { exact: true });
  await page.keyboard.type("first thought", { delay: 15 });
  assert.equal(await title.inputValue(), "first thought");
  await title.fill("移动端阅读与写作体验");
  await title.press("Enter");
  const body = page.getByLabel("笔记正文", { exact: true });
  assert(await body.evaluate((el) => el.matches(":focus")));
  await keyboardViewport(420);
  const tools = page.getByRole("group", { name: "键盘写作工具" });
  await tools.waitFor();
  const bounds = await tools.boundingBox();
  assert(bounds.y + bounds.height <= 421);
  const bold = tools.getByRole("button", { name: "加粗" });
  await touchTarget(bold);
  await bold.tap();
  await page.keyboard.insertText("想法");
  assert.equal(await body.innerText(), "**想法**");
  await keyboardViewport(page.viewportSize().height);
  await tools.waitFor({ state: "hidden" });
  await page
    .getByLabel("笔记正文", { exact: true })
    .fill("# 灵感\n\n把阅读变成思考，再把思考留在笔记里。\n\n## 行动\n\n明天继续。");
  assert.equal(await page.locator(".knowledge-mobile-actions").count(), 0);
  assert((await page.locator(".knowledge-toolbar").boundingBox()).height <= 64);
  await page.locator(".knowledge-status-line").filter({ hasText: "已保存到本机" }).waitFor();
  const modes = page.getByRole("group", { name: "视图模式", exact: true });
  await modes.getByRole("button", { name: "阅读", exact: true }).click();
  await page
    .locator(".knowledge-prose")
    .getByRole("heading", { name: "灵感", exact: true })
    .waitFor();
  await modes.getByRole("button", { name: "编辑", exact: true }).click();
  await button("更多写作工具").click();
  await page
    .locator(".knowledge-tools-menu")
    .getByRole("button", { name: "源码", exact: true })
    .click();
  assert.match(await page.getByLabel("笔记正文", { exact: true }).innerText(), /# 灵感/);

  await page.locator(".knowledge-status-trigger").click();
  const sync = page.locator(".knowledge-sync-popover");
  await sync.waitFor();
  await sync.getByRole("button", { name: "设置同步", exact: true }).click({ trial: true });
  for (const control of await sync.locator("button, .knowledge-checkbox").all())
    await touchTarget(control);
  await keyboardViewport(220);
  await page.waitForFunction(() => {
    const box = document.querySelector(".knowledge-sync-popover").getBoundingClientRect();
    return box.top >= 0 && box.bottom <= visualViewport.height;
  });
  await page.keyboard.press("Escape");
  await sync.waitFor({ state: "hidden" });
  await keyboardViewport(page.viewportSize().height);

  await button("更多操作").click();
  const actions = page.getByRole("menu", { name: "更多操作", exact: true });
  assert((await actions.getByRole("menuitem").count()) <= 9, "mobile actions stay concise");
  await actions.getByRole("menuitem", { name: "笔记库管理", exact: true }).click();
  await actions.getByRole("menuitem", { name: "恢复 ZIP 备份", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await actions.getByRole("menuitem", { name: "应用设置", exact: true }).click();
  await actions.getByRole("menuitem", { name: "安装与离线", exact: true }).click();
  const installation = page.getByRole("dialog", { name: "笔记 · 安装与离线", exact: true });
  await installation.waitFor();
  await page.keyboard.press("Escape");
  await installation.waitFor({ state: "hidden" });

  await button("切换笔记列表").click();
  const library = page.getByRole("dialog", { name: "笔记库", exact: true });
  await modalFocus(library);
  await fitsKeyboard(library, 420);
  await library
    .getByRole("button", { name: "笔记操作：移动端阅读与写作体验", exact: true })
    .click();
  const noteMenu = page.getByRole("menu", { name: "目录树操作", exact: true });
  await noteMenu.getByRole("menuitem", { name: "收藏", exact: true }).click();
  await noteMenu.waitFor({ state: "hidden" });
  await library.getByRole("button", { name: "收藏", exact: true }).click();
  assert.equal(await library.locator(".knowledge-result").count(), 1);
  await page.keyboard.press("Escape");
  await library.waitFor({ state: "hidden" });
  assert(await button("切换笔记列表").evaluate((element) => element === document.activeElement));

  await button("更多写作工具").click();
  await button("大纲、链接与属性").click();
  const info = page.getByRole("dialog", { name: "笔记信息", exact: true });
  await info.getByRole("button", { name: "行动", exact: true }).click();
  await info.waitFor({ state: "hidden" });
  await button("编辑笔记属性").click();
  await info.getByRole("button", { name: "添加标签", exact: true }).click();
  await info.getByLabel("笔记标签", { exact: true }).fill("移动体验");
  await info.getByLabel("笔记标签", { exact: true }).press("Enter");
  await fitsKeyboard(info, 420);
  await info.getByRole("button", { name: "关闭", exact: true }).click();

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await noOverflow();
    const toolbar = await page.locator(".knowledge-toolbar").boundingBox();
    const editor = await page.locator(".knowledge-editor").boundingBox();
    assert(editor.y >= toolbar.y + toolbar.height - 1, "toolbar overlaps the document");
    const tools = await page.locator(".knowledge-document-toolbar").boundingBox();
    const title = await page.getByLabel("笔记标题", { exact: true }).boundingBox();
    assert(
      title.y >= tools.y + tools.height,
      "document tools overlap the title in the independent entry",
    );
    assert(toolbar.height <= 64, "editing keeps one toolbar row");
    for (const name of ["切换笔记列表", "更多操作", "更多写作工具"])
      await touchTarget(button(name));
    await touchTarget(modes.getByRole("button", { name: "阅读", exact: true }));
    await page.screenshot({ path: new URL(`mobile-knowledge-${width}.png`, shots).pathname });
  }
  await page.reload();
  assert.equal(
    await page.getByLabel("笔记标题", { exact: true }).inputValue(),
    "移动端阅读与写作体验",
  );
  assert.match(await page.getByLabel("笔记正文", { exact: true }).innerText(), /明天继续/);

  // A real long-form note: complete title, compact reading chrome, and reachable final paragraph.
  const longTitle = "OpenCode V2 上手体验与工具适配：在手机上整理长篇阅读笔记";
  await page.getByLabel("笔记标题", { exact: true }).fill(longTitle);
  await page
    .getByLabel("笔记正文", { exact: true })
    .fill(
      [
        "# OpenCode V2 上手体验",
        "## 版本定位",
        ...Array.from(
          { length: 5 },
          () =>
            "- 这是用于检查手机长文阅读的段落。链接、工具名称与中文内容应自然换行，正文保持清晰可读。",
        ),
        "## 变化与亮点",
        ...Array.from(
          { length: 12 },
          () =>
            "阅读时可以通过目录直接跳转，调整字号和行距，也可以随时返回编辑，继续整理自己的笔记。",
        ),
        "长文阅读结束标记。",
      ].join("\n\n"),
    );
  await page.locator(".knowledge-status-line").filter({ hasText: "已保存到本机" }).waitFor();
  await modes.getByRole("button", { name: "阅读", exact: true }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await noOverflow();
    await button("阅读设置").click({ trial: true });
    const toolbar = await page.locator(".knowledge-toolbar").boundingBox();
    assert(toolbar.height <= 64, "reading uses one toolbar row on a phone");
    const title = page.getByLabel("笔记标题", { exact: true });
    await page.waitForFunction(() => {
      const title = document.querySelector('[aria-label="笔记标题"]');
      return title.scrollHeight <= title.clientHeight + 1;
    });
    assert(
      await title.evaluate((element) => element.readOnly),
      "reading never opens the title keyboard",
    );
    assert((await title.boundingBox()).height > 40, "a long title wraps onto multiple lines");
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForFunction(
        (value) => document.documentElement.dataset.theme === value,
        theme,
      );
      await page.screenshot({
        path: new URL(`mobile-knowledge-reading-${width}-${theme}.png`, shots).pathname,
      });
    }
  }
  await button("阅读设置").click();
  const readingSettings = page.getByRole("dialog", { name: "写作与阅读设置", exact: true });
  for (const control of await readingSettings.getByRole("button").all()) await touchTarget(control);
  assert.equal(
    await readingSettings.getByRole("button", { name: "打字机模式", exact: true }).count(),
    0,
  );
  await readingSettings
    .getByRole("group", { name: "正文字号", exact: true })
    .getByRole("button", { name: "大", exact: true })
    .click();
  await page.locator('.knowledge-editor[data-reading-size="large"]').waitFor();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".knowledge-prose")).fontSize === "20px",
  );
  await readingSettings
    .getByRole("group", { name: "正文字号", exact: true })
    .getByRole("button", { name: "标准", exact: true })
    .click();
  await page.locator('.knowledge-editor[data-reading-size="standard"]').waitFor();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".knowledge-prose")).fontSize === "17px",
  );
  await readingSettings
    .getByRole("group", { name: "阅读外观", exact: true })
    .getByRole("button", { name: "浅色", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.theme === "light" &&
      !document.documentElement.classList.contains("dark"),
  );
  await page.keyboard.press("Escape");
  await button("阅读设置").click();
  await button("阅读目录").click();
  await info.getByRole("button", { name: "变化与亮点", exact: true }).click();
  await info.waitFor({ state: "hidden" });
  const heading = page
    .locator(".knowledge-prose")
    .getByRole("heading", { name: "变化与亮点", exact: true });
  await heading.waitFor();
  const headingBox = await heading.boundingBox();
  const contentBox = await page.locator(".knowledge-content").boundingBox();
  assert(
    headingBox.y >= contentBox.y && headingBox.y < contentBox.y + 80,
    "outline jumps to the selected heading",
  );
  await page.locator(".knowledge-content").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const ending = await page
    .locator(".knowledge-prose")
    .getByText("长文阅读结束标记。", { exact: true })
    .boundingBox();
  assert(
    ending.y >= contentBox.y && ending.y + ending.height <= contentBox.y + contentBox.height,
    "the last paragraph remains above the footer",
  );
  await page.reload();
  await page.locator('.knowledge-document[data-view="read"]').waitFor();
  assert.equal(
    await page.locator("html").getAttribute("data-theme"),
    "light",
    "explicit reading appearance survives restart over the dark system preference",
  );
  assert.equal(await page.getByLabel("笔记标题", { exact: true }).inputValue(), longTitle);
  await page.setViewportSize({ width: 640, height: 360 });
  await noOverflow();
  await page.waitForFunction(() => {
    const title = document.querySelector('[aria-label="笔记标题"]');
    return title.scrollHeight <= title.clientHeight + 1;
  });
  await button("阅读设置").click();
  await readingSettings
    .getByRole("group", { name: "阅读外观", exact: true })
    .getByRole("button", { name: "跟随系统", exact: true })
    .click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("更多操作").click();
  await actions.getByRole("menuitem", { name: "笔记库管理", exact: true }).click();
  await actions.getByRole("menuitem", { name: "新建笔记", exact: true }).click();
  await page.getByLabel("笔记正文", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("笔记标题", { exact: true }).inputValue(),
    "",
    "new notes still open for writing",
  );

  await page.goto(`${origin}${server ? "/pwa/reader/" : "/reader"}`);
  await page.locator(".reader-reading-scroll").waitFor();
  await button("导入第一本书").click({ trial: true });
  const readerToolbar = await page.locator(".reader-toolbar").boundingBox();
  const welcome = await page.locator(".reader-welcome").boundingBox();
  assert(
    welcome.y >= readerToolbar.y + readerToolbar.height - 1,
    "Reader toolbar does not cover the welcome prompt",
  );
  await button("先读示例").click();
  await page.reload();
  await page.locator(".reader-reading-scroll").waitFor();
  assert.equal(await page.locator(".reader-welcome").count(), 0, "sample choice survives restart");
  // The sample is not a personal library entry. Exercise book actions on an import.
  await page.getByLabel("导入阅读文件", { exact: true }).setInputFiles({
    name: "移动阅读.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第一章 书房\n\n安静地阅读一本书。\n\n第二章 散步\n\n把想法记下来。"),
  });
  await page.getByText("导入完成", { exact: true }).waitFor();
  await button("打开阅读设置").click();
  const settings = page.getByRole("dialog", { name: "阅读设置", exact: true });
  await modalFocus(settings);
  const increment = button("增大字号");
  const sizeBox = await increment.boundingBox();
  const settingsBox = await settings.locator(".reader-settings-sheet").boundingBox();
  assert(
    sizeBox.y + sizeBox.height <= settingsBox.y + settingsBox.height,
    "font size requires scrolling past advanced settings",
  );
  await increment.click();
  await button("关闭阅读设置").click();
  await button("目录").click();
  await page.getByRole("tab", { name: /^书签/u }).click();
  await button("标记当前位置").click();
  await button("移除当前位置书签").waitFor();
  await page.getByRole("tab", { name: /^笔记/u }).click();
  await button("添加阅读笔记").click();
  const composer = page.getByRole("dialog", { name: "添加批注", exact: true });
  await composer.getByLabel("笔记内容", { exact: true }).fill("从移动端记录一段阅读想法。");
  await fitsKeyboard(composer.locator(".reader-note-sheet"), 420);
  await button("保存笔记").click();
  await composer.waitFor({ state: "hidden" });

  await button("在当前读物中搜索").click();
  const search = page.getByRole("dialog", { name: "搜索原文", exact: true });
  const query = search.getByRole("combobox");
  await query.fill("阅读");
  await search.getByRole("option").first().waitFor();
  await query.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert(await search.isVisible(), "IME confirmation must not navigate");
  await fitsKeyboard(search.locator(".reader-search-panel"), 420);
  await modalFocus(search, true);
  await search.getByRole("option").first().click();
  await search.waitFor({ state: "hidden" });
  await page.locator('[data-reader-search-match="true"]').first().waitFor({ state: "attached" });

  await button("打开书库").click();
  const books = page.getByRole("dialog", { name: "书库", exact: false });
  await books.locator(".reader-library-panel").waitFor();
  await books.getByRole("button", { name: "读物操作：移动阅读", exact: true }).click();
  await page.getByRole("menuitem", { name: /^重命名/u }).waitFor();
  await page.keyboard.press("Escape");
  assert(await books.isVisible());
  await books.getByRole("button", { name: "收起书库", exact: true }).click();
  await button("退出搜索导航").click();
  await button("目录").click();
  await page.getByRole("tab", { name: /^笔记/u }).click();
  await page.getByText("从移动端记录一段阅读想法。", { exact: true }).waitFor();
  await page.keyboard.press("Escape");

  for (const viewport of [
    { width: 320, height: 844 },
    { width: 390, height: 844 },
    { width: 812, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await noOverflow();
    for (const name of ["打开书库", "在当前读物中搜索", "打开阅读设置", "更多阅读操作"])
      await touchTarget(button(name));
    await button("打开阅读设置").click();
    await button("排版").click();
    await page.getByRole("button", { name: "应用舒适屏幕排版", exact: true }).waitFor();
    await noOverflow();
    await page.screenshot({
      path: new URL(`mobile-reader-settings-${viewport.width}.png`, shots).pathname,
    });
    await button("关闭阅读设置").click();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button("打开阅读设置").click();
  await page
    .getByRole("group", { name: "阅读主题", exact: true })
    .getByRole("button", { name: "夜间", exact: true })
    .click();
  await button("关闭阅读设置").click();
  await page.screenshot({ path: new URL("mobile-reader-night.png", shots).pathname });
  assert.deepEqual(errors, []);
  console.log(
    "mobile knowledge + reader PASSED: editing, save/restore, touch targets, modal focus, quick actions, IME search, notes, narrow screens, landscape and keyboard viewport bounds",
  );
} catch (error) {
  await page
    .screenshot({ path: new URL("mobile-knowledge-reader-failure.png", shots).pathname })
    .catch(() => {});
  throw error;
} finally {
  await browser.close();
  await server?.close();
}
