export function rotationData(csv: string) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const names = header!
    .split(",")
    .map((v) => v.trim())
    .slice(1);
  if (
    names.length < 2 ||
    names.length > 13 ||
    names.some((v) => !v) ||
    new Set(names).size !== names.length
  )
    throw Error("需提供 1 个基准和 1–12 个行业，名称不能重复。");
  if (lines.length < 25) throw Error("至少需要 25 个共同交易日。");
  const dates: string[] = [];
  const values = lines.map((line, i) => {
    const [date, ...cells] = line.split(",").map((v) => v.trim());
    const time = Date.parse(date!);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date!) ||
      !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== date ||
      date! <= (dates.at(-1) ?? "")
    )
      throw Error("第 " + (i + 2) + " 行：日期应为 YYYY-MM-DD，严格升序。");
    dates.push(date!);
    const row = cells.map(Number);
    if (row.length !== names.length || row.some((v) => !Number.isFinite(v) || v <= 0))
      throw Error("第 " + (i + 2) + " 行：各列均需正数收盘价。");
    return row;
  });
  const series = names.slice(1).map((name, i) => {
    const ratio = values.map((r) => r[i + 1]! / r[0]!);
    const strength = ratio
      .slice(19)
      .map((v, j) => (100 * v) / (ratio.slice(j, j + 20).reduce((a, b) => a + b, 0) / 20));
    const points = strength.slice(5).map((x, j) => ({ x, y: (100 * x) / strength[j]! }));
    if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
      throw Error("价格超出可计算范围");
    return { name, points };
  });
  return { dates: dates.slice(24), series, benchmark: names[0]! };
}
