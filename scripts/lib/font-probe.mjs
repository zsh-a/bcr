import assert from "node:assert/strict";

export async function createFontProbe(page, cdp) {
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");

  return async function fonts(selector) {
    await page.evaluate(() => document.fonts.ready);
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    assert.ok(nodeId, `font sample exists: ${selector}`);
    const sample = async (id) =>
      (await cdp.send("CSS.getPlatformFontsForNode", { nodeId: id })).fonts;
    // Chromium paints multiline textarea text in the user-agent shadow tree.
    if (
      await page
        .locator(selector)
        .first()
        .evaluate((el) => el instanceof HTMLTextAreaElement)
    ) {
      await cdp.send("DOM.requestChildNodes", { nodeId, pierce: true });
      const { node } = await cdp.send("DOM.describeNode", { nodeId, pierce: true });
      const shadow = node.shadowRoots[0].nodeId;
      await cdp.send("DOM.requestChildNodes", { nodeId: shadow, depth: -1 });
      const { node: tree } = await cdp.send("DOM.describeNode", { nodeId: shadow, depth: -1 });
      const layers = tree.children.filter((child) => child.nodeType === 1);
      return (await Promise.all(layers.map((child) => sample(child.nodeId)))).flat();
    }
    return sample(nodeId);
  };
}
