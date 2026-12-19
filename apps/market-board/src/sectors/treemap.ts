// A balanced binary partition keeps the area exact and avoids very thin strips.
export function treemap<T>(items: readonly T[], weight: (v: T) => number, aspect = 2) {
  const boxes: { item: T; x: number; y: number; width: number; height: number }[] = [];
  const rows = items
    .map((item) => ({ item, w: weight(item) }))
    .filter((v) => v.w > 0)
    .sort((a, b) => b.w - a.w);
  function split(group: typeof rows, x: number, y: number, width: number, height: number) {
    if (!group.length) return;
    if (group.length === 1) {
      boxes.push({ item: group[0]!.item, x, y, width, height });
      return;
    }
    const sum = group.reduce((t, v) => t + v.w, 0);
    let i = 1,
      left = group[0]!.w;
    while (i < group.length - 1 && left + group[i]!.w / 2 < sum / 2) left += group[i++]!.w;
    const f = left / sum;
    if (width * aspect >= height) {
      split(group.slice(0, i), x, y, width * f, height);
      split(group.slice(i), x + width * f, y, width * (1 - f), height);
    } else {
      split(group.slice(0, i), x, y, width, height * f);
      split(group.slice(i), x, y + height * f, width, height * (1 - f));
    }
  }
  split(rows, 0, 0, 100, 100);
  return boxes;
}
