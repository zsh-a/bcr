export type PricePoint = { date: string; close: number };
export interface Line {
  name: string;
  values: (number | null)[];
}

// Compare only common trading dates; a holiday must not become a zero return.
function commonCloses(inputs: readonly (readonly PricePoint[])[]) {
  const series = inputs.map((points) => new Map(points.map((p) => [p.date, p.close])));
  const dates = Array.from(series[0]?.keys() ?? [])
    .filter((d) => series.every((s) => s.has(d)))
    .sort();
  return { dates, closes: series.map((prices) => dates.map((date) => prices.get(date)!)) };
}

export function alignPrices(
  rows: { name: string; points: readonly PricePoint[] }[],
  relative: boolean,
) {
  const { dates, closes } = commonCloses(rows.map((row) => row.points));
  const lines = closes.map((values, i) => {
    const base = values[0];
    return {
      name: rows[i]!.name,
      values: relative ? values.map((v) => (base ? (v / base - 1) * 100 : null)) : values,
    };
  });
  return { dates, lines };
}

export function returnCorrelation(a: readonly PricePoint[], b: readonly PricePoint[]) {
  const { closes } = commonCloses([a, b]);
  const returns = closes.map((values) => values.slice(1).map((v, i) => v / values[i]! - 1));
  const n = returns[0]!.length;
  if (n < 5) return null;
  if (returns.some((row) => row.some((v) => !Number.isFinite(v)))) return null;
  const centered = returns.map((values) => {
    const mean = values.reduce((s, v) => s + v, 0) / n;
    return values.map((v) => v - mean);
  });
  const x = centered[0]!,
    y = centered[1]!;
  const dot = (l: number[], r: number[]) => l.reduce((sum, v, i) => sum + v * r[i]!, 0);
  const scale = Math.sqrt(dot(x, x) * dot(y, y));
  return scale > 0 ? { r: Math.max(-1, Math.min(1, dot(x, y) / scale)), n } : null;
}
