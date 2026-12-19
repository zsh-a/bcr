import { useState } from "react";
import type { MarketSectorPulse as Sector } from "@bcr/market-data";
import { compact, signed, tone } from "../data/marketFormat";
export function Flow({ sectors, onSelect }: { sectors: Sector[]; onSelect: (s: Sector) => void }) {
  const [focus, setFocus] = useState("");
  const rows = sectors
    .filter((s) => s.mainNetInflowPercent !== null && Number(s.totalMarketCap) > 0)
    .sort((a, b) => b.totalMarketCap! - a.totalMarketCap!);
  const maxX = Math.max(...rows.map((s) => Math.abs(s.mainNetInflowPercent!))) || 1,
    maxY = Math.max(...rows.map((s) => Math.abs(s.changePercent))) || 1;
  const active = rows.find((s) => s.code === focus);
  const label = (s: Sector) =>
    s.name +
    " · 净流入占比 " +
    signed(s.mainNetInflowPercent!) +
    " · 涨跌 " +
    signed(s.changePercent) +
    " · 市值 " +
    compact(s.totalMarketCap);
  if (!rows.length)
    return (
      <p className="ma-caption">缺少主力净流入占比或市值，无法绘制气泡。已保留可用的行业数据。</p>
    );
  return (
    <>
      <div className="ma-plane ma-flow">
        <span>↑ 涨幅 {signed(maxY)}</span>
        <span>流入上涨</span>
        <span>流出下跌</span>
        <span>净流入占比 {signed(maxX)} →</span>
        {rows.map((s, i) => {
          const size =
            "max(10px, calc(min(76px,15cqw) * " +
            Math.sqrt(s.totalMarketCap! / rows[0]!.totalMarketCap!) +
            "))";
          const crowd = rows
            .slice(0, i)
            .some(
              (other) =>
                Math.abs(s.changePercent - other.changePercent) / maxY < 0.13 &&
                Math.abs(s.mainNetInflowPercent! - other.mainNetInflowPercent!) / maxX < 0.35,
            );
          return (
            <button
              type="button"
              className={tone(s.changePercent)}
              key={s.code}
              style={{
                left: 50 + (40 * s.mainNetInflowPercent!) / maxX + "%",
                top: 50 - (35 * s.changePercent) / maxY + "%",
                width: size,
                height: size,
              }}
              onClick={() => onSelect(s)}
              aria-label={label(s)}
              onFocus={() => setFocus(s.code)}
              onMouseEnter={() => setFocus(s.code)}
              onMouseLeave={() => setFocus("")}
              onBlur={() => setFocus("")}
            >
              <b hidden={focus ? focus !== s.code : crowd || i >= 8}>{s.name}</b>
            </button>
          );
        })}
      </div>
      <p className="ma-caption">
        {active
          ? label(active)
          : "横轴：主力净流入占比 · 纵轴：当日涨跌幅 · 气泡大小：总市值" +
            (rows.length < sectors.length
              ? " · " + (sectors.length - rows.length) + " 个行业缺数据"
              : "")}
      </p>
    </>
  );
}
