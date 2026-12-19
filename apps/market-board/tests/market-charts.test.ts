import { describe, it, expect } from "vitest";
import { alignPrices, returnCorrelation } from "../src/components/chartData";
import { rotationData } from "../src/sectors/rotationData";
import { treemap } from "../src/sectors/treemap";
const points = (prices: number[]) =>
  prices.map((close, i) => ({ date: "2025-01-0" + (i + 1), close }));
describe("Market chart semantics", () => {
  it("rebases prices on the first shared close and does not fill holidays", () => {
    const a = points([99, 100, 120, 150]),
      b = points([49, 50, 54, 60]).filter((_, i) => i === 1 || i === 3);
    const result = alignPrices(
      [
        { name: "a", points: a },
        { name: "b", points: b },
      ],
      true,
    );
    expect(result.dates).toEqual(["2025-01-02", "2025-01-04"]);
    expect(result.lines[0]!.values).toEqual([0, 50]);
    expect(result.lines[1]!.values[1]).toBeCloseTo(20);
    expect(alignPrices([{ name: "a", points: points([0, 100]) }], true).lines[0]!.values).toEqual([
      null,
      null,
    ]);
  });
  it("correlates common-interval returns, not price levels, and rejects short or flat samples", () => {
    const a = points([100, 120, 60, 90, 135, 135]),
      b = points([100, 80, 120, 60, 30, 30]);
    expect(returnCorrelation(a, b)?.r).toBeCloseTo(-1);
    expect(returnCorrelation(a, b)?.n).toBe(5);
    expect(returnCorrelation(a, b.slice(1))).toBeNull();
    expect(returnCorrelation(a, points([10, 10, 10, 10, 10, 10]))).toBeNull();
  });
  it("partitions only positive caps, preserving each area without overlap", () => {
    const boxes = treemap([1, 0, 2, 3, 4], (n) => n);
    expect(boxes).toHaveLength(4);
    for (const [i, b] of boxes.entries()) {
      expect(b.width * b.height).toBeCloseTo(b.item * 1000);
      for (const a of boxes.slice(0, i))
        expect(
          Math.min(
            a.x + a.width - b.x,
            b.x + b.width - a.x,
            a.y + a.height - b.y,
            b.y + b.height - a.y,
          ),
        ).toBeLessThan(1e-8);
    }
  });
  const csv = [
    "日期,市场,同步,上行",
    ...Array.from({ length: 26 }, (_, i) =>
      ["2025-01-" + String(i + 1).padStart(2, "0"), 100, 200, 100 + i].join(","),
    ),
  ].join("\n");
  it("uses 20 observations for relative strength and five further closes for momentum", () => {
    const r = rotationData(csv);
    expect(r.dates).toEqual(["2025-01-25", "2025-01-26"]);
    expect(r.series[0]!.points[0]).toEqual({ x: 100, y: 100 });
    const p = r.series[1]!.points[0]!;
    expect(p.x).toBeCloseTo((100 * 124) / 114.5);
    expect(p.y).toBeCloseTo(p.x / (119 / 109.5));
  });
  it("rejects dates out of order, gaps in columns, and zero benchmarks", () => {
    expect(() => rotationData(csv.replace("01-25", "01-24"))).toThrow("日期");
    expect(() => rotationData(csv.replace(",200,", ",,"))).toThrow("收盘价");
    expect(() => rotationData(csv.replace(",100,", ",0,"))).toThrow("收盘价");
    expect(() => rotationData(csv.split("\n").slice(0, 25).join("\n"))).toThrow("25");
  });
});
