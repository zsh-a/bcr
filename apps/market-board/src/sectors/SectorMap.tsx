import { useState } from "react";
import type { MarketSectorPulse as Sector } from "@bcr/market-data";
import { compact, signed } from "../data/marketFormat";
import { treemap } from "./treemap";
export const metrics = {
  changePercent: "涨跌幅",
  mainNetInflow: "主力净流入",
  turnoverRate: "换手率",
};
type Metric = keyof typeof metrics;
export function sectorValue(s: Sector, key: Metric) {
  const n = s[key];
  return n === null
    ? "—"
    : key === "mainNetInflow"
      ? compact(n)
      : key === "turnoverRate"
        ? n.toFixed(2) + "%"
        : signed(n);
}
export function SectorMap({
  sectors,
  onSelect,
  compactView = false,
  metric = "changePercent",
  equal = false,
}: {
  sectors: readonly Sector[];
  onSelect: (sector: Sector) => void;
  compactView?: boolean;
  metric?: Metric;
  equal?: boolean;
}) {
  const [hover, setHover] = useState("");
  const missing = sectors.filter((s) => (s.totalMarketCap ?? 0) <= 0).length;
  const uniform = equal || missing === sectors.length;
  const boxes = treemap(
    sectors,
    (s) => (uniform ? 1 : (s.totalMarketCap ?? 0)),
    compactView ? 1.8 : 2.3,
  );
  const peak = Math.max(...sectors.map((s) => Math.abs(s[metric] ?? 0))) || 1;
  const active = sectors.find((s) => s.code === hover);
  return (
    <>
      <div
        className={"ma-sector-map" + (compactView ? " compact" : "")}
        onMouseLeave={() => setHover("")}
      >
        {boxes.map(({ item: s, x, y, width, height }) => {
          const v = s[metric],
            color = !v
              ? "var(--color-muted)"
              : metric === "turnoverRate"
                ? "var(--color-accent)"
                : v > 0
                  ? "var(--ma-positive)"
                  : "var(--ma-negative)";
          const label =
            s.name +
            " · " +
            metrics[metric] +
            " " +
            sectorValue(s, metric) +
            " · 市值 " +
            compact(s.totalMarketCap);
          return (
            <button
              type="button"
              key={s.code}
              onMouseEnter={() => setHover(s.code)}
              onFocus={() => setHover(s.code)}
              onBlur={() => setHover("")}
              onClick={() => onSelect(s)}
              aria-label={label}
              title={label}
              style={{
                left: x + "%",
                top: y + "%",
                width: width + "%",
                height: height + "%",
                background:
                  v === null
                    ? "var(--color-bg)"
                    : "color-mix(in srgb," +
                      color +
                      " " +
                      (11 + 42 * Math.sqrt(Math.abs(v) / peak)) +
                      "%,var(--color-surface))",
              }}
            >
              <b>{s.name}</b>
              <strong>{sectorValue(s, metric)}</strong>
            </button>
          );
        })}
      </div>
      <div className="ma-map-key">
        <span>
          {active
            ? active.name +
              " · " +
              sectorValue(active, metric) +
              " · 市值 " +
              compact(active.totalMarketCap)
            : (uniform ? "等面积" : "面积 · 总市值") +
              "　颜色 · " +
              metrics[metric] +
              (!uniform && missing ? "（" + missing + " 个行业缺市值，见列表）" : "")}
        </span>
        <span>
          {metric === "turnoverRate" ? "低" : metric === "mainNetInflow" ? "流出" : "跌"}
          <i className={metric === "turnoverRate" ? "single" : ""} />
          {metric === "turnoverRate" ? "高" : metric === "mainNetInflow" ? "流入" : "涨"}
        </span>
      </div>
    </>
  );
}
