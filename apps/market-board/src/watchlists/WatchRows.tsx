import { marketInstrumentName, type QuoteSnapshot } from "@bcr/market-data";
import { Button } from "@bcr/react";
import { ArrowUp, Star } from "lucide-react";
import { useState } from "react";
import { price, qualityLabel, signed, tone } from "../data/marketFormat";
import { useQuoteTrends } from "../overview/useQuoteTrends";
import { alignPrices, returnCorrelation } from "../components/chartData";
import { SeriesChart, SeriesLegend } from "../components/SeriesChart";
import { Sparkline } from "../components/Sparkline";

export function WatchRows({
  quotes,
  group,
  onMove,
  onOpen,
  onWatch,
}: {
  quotes: QuoteSnapshot[];
  group: string;
  onMove: (from: string, to: string) => void;
  onOpen: (q: QuoteSnapshot) => void;
  onWatch: (id: string) => void;
}) {
  const trends = useQuoteTrends(quotes, true);
  const storageKey = "bcr.market.compare." + group;
  const [ids, setIds] = useState<string[] | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === null ? null : saved.split("|").slice(0, 6);
    } catch {
      return null;
    }
  });
  const [sort, setSort] = useState("manual"),
    [saved, setSaved] = useState("");
  const rows = quotes.map((q) => {
    const id = q.instrument.id,
      series = trends.get(id)?.series,
      points = series?.points ?? [];
    const change = points.length >= 2 ? 100 * (points.at(-1)!.close / points[0]!.close - 1) : null;
    return {
      id,
      q,
      points,
      name: marketInstrumentName(q.instrument),
      change,
      cached: series?.quality === "cached",
    };
  });
  const selected = (ids ?? rows.slice(0, 4).map((r) => r.id)).filter((id) =>
    rows.some((r) => r.id === id),
  );
  const comparison = rows.filter((r) => selected.includes(r.id));
  const chart = alignPrices(comparison, true);
  const ordered =
    sort === "manual"
      ? rows
      : rows.toSorted((a, b) =>
          sort === "day"
            ? b.q.changePercent - a.q.changePercent
            : (b.change ?? -Infinity) - (a.change ?? -Infinity),
        );
  if (!rows.length) return null;
  return (
    <>
      <div className="ma-between">
        <div className="ma-tabs">
          <select aria-label="自选排序" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="manual">自定义顺序</option>
            <option value="day">当日涨跌</option>
            <option value="period">区间涨跌</option>
          </select>
          <small>勾选对比 · {selected.length}/6</small>
        </div>
        <Button
          size="sm"
          onClick={() => {
            try {
              localStorage.setItem(storageKey, selected.join("|"));
              setSaved("已保存");
            } catch {
              setSaved("存储不可用");
            }
          }}
        >
          {saved || "保存对比组合"}
        </Button>
      </div>
      <div className="ma-watch-rows">
        {ordered.map(({ q, id, points, name, change, cached }, i) => (
          <div
            key={id}
            draggable={sort === "manual"}
            onDragStart={(e) => e.dataTransfer.setData("text/plain", id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              if (sort === "manual") onMove(e.dataTransfer.getData("text/plain"), id);
            }}
          >
            <input
              type="checkbox"
              aria-label={"对比 " + name}
              checked={selected.includes(id)}
              disabled={!selected.includes(id) && selected.length >= 6}
              onChange={(e) => {
                setIds(e.target.checked ? [...selected, id] : selected.filter((v) => v !== id));
                setSaved("");
              }}
            />
            <button type="button" className="ma-watch-open" onClick={() => onOpen(q)}>
              <span>
                <b>{name}</b>
                <small>
                  {q.instrument.symbol} · {qualityLabel(q.quality)}
                </small>
              </span>
              {points.length >= 2 && (
                <Sparkline values={points.map((p) => p.close)} positive={change! > 0} />
              )}
              <strong>
                {price(q.price)}
                <small className={tone(q.changePercent)}>{signed(q.changePercent)}</small>
              </strong>
              <em className={tone(change)}>
                {change === null ? "—" : signed(change)}
                <small>
                  {points.length ? points.length + " 日" + (cached ? " · 缓存" : "") : "暂无走势"}
                </small>
              </em>
            </button>
            {sort === "manual" && (
              <Button
                variant="ghost"
                className="ui-icon-btn"
                aria-label={"上移 " + name}
                disabled={!i}
                onClick={() => onMove(id, ordered[i - 1]!.id)}
              >
                <ArrowUp size={14} />
              </Button>
            )}
            <Button
              variant="ghost"
              className="ui-icon-btn"
              aria-label={"移除自选 " + name}
              aria-pressed
              onClick={() => onWatch(id)}
            >
              <Star size={16} />
            </Button>
          </div>
        ))}
      </div>
      {comparison.length >= 2 && (
        <div className="ma-watch-compare">
          <section>
            <h2>区间涨跌 · 共同交易日</h2>
            {chart.dates.length >= 2 ? (
              <>
                <SeriesChart {...chart} label="自选本币涨跌对比" unit="%" />
                <SeriesLegend lines={chart.lines} unit="%" />
              </>
            ) : (
              <p className="ma-caption">共同交易日不足，请检查勾选标的的历史走势。</p>
            )}
          </section>
          <section>
            <h2>收益相关性</h2>
            <div className="ma-matrix">
              <table>
                <thead>
                  <tr>
                    <th></th>
                    {comparison.map((r) => (
                      <th key={r.id}>{r.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((a) => (
                    <tr key={a.id}>
                      <th>{a.name}</th>
                      {comparison.map((b) => {
                        const data = returnCorrelation(a.points, b.points);
                        return (
                          <td
                            key={b.id}
                            title={data ? "样本数 " + data.n : "样本不足或无波动"}
                            style={{
                              background: data
                                ? "color-mix(in srgb,var(--color-" +
                                  (data.r >= 0 ? "accent" : "amber") +
                                  ") " +
                                  Math.round(38 * Math.abs(data.r)) +
                                  "%,transparent)"
                                : undefined,
                            }}
                          >
                            {data ? data.r.toFixed(2) : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ma-caption">
              近 20 日按两两共同收盘日计算本币收益率的皮尔逊相关系数。少于 5 组或无波动时留空。
            </p>
          </section>
        </div>
      )}
    </>
  );
}
