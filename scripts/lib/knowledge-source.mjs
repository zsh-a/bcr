/** Open the real writing tools so checks use the same source mode as users. */
export async function setSource(page, enabled = true) {
  const editor = page.locator(".knowledge-editor");
  if (((await editor.getAttribute("data-source")) === "on") === enabled) return;
  if (enabled) {
    await page.getByRole("button", { name: "更多写作工具", exact: true }).click();
    await page.getByRole("button", { name: "源码", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "编辑", exact: true }).click();
  }
  await page
    .locator(
      enabled ? '.knowledge-editor[data-source="on"]' : ".knowledge-editor:not([data-source])",
    )
    .waitFor();
}
