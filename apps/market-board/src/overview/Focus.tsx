import { useState, useMemo } from "react";
import {
  marketInstrumentName,
  type MarketInstrument,
  type QuoteSnapshot,
  type MarketRegion,
  type HistoryRange,
} from "@bcr/market-data";
import { Button, Dialog } from "@bcr/react";
import { Maximize2, ChevronRight } from "lucide-react";
import { SeriesChart, SeriesLegend } from "../components/SeriesChart";
import { alignPrices } from "../components/chartData";
import { DataStamp } from "../components/DataStamp";
import { price, signed, tone } from "../data/marketFormat";
import { useMarketHistory } from "../instrument/useMarketHistory";
import { QuoteCard } from "./QuoteCard";
import { useQuoteTrends, type QuoteTrendResource } from "./useQuoteTrends";

type Region = MarketRegion | "ALL";
type Range = HistoryRange | "5D";
const regions = { ALL: "全部", CN: "A 股", HK: "港股", US: "美股", GLOBAL: "全球" };
function useSeries(
  quote: QuoteSnapshot | undefined,
  trend: QuoteTrendResource | undefined,
  range: Range,
) {
  const short = range === "1M" || range === "5D";
  const history = useMarketHistory(short ? undefined : quote, range === "5D" ? "1M" : range);
  const points = short ? trend?.series?.points : history.series?.bars;
  return {
    points,
    loading: short ? trend?.loading : history.loading,
    cached: (short ? trend : history)?.series?.quality === "cached",
  };
}
export function Focus({
  quotes,
  region,
  setRegion,
  watched,
  toggle,
  open,
}: {
  quotes: QuoteSnapshot[];
  region: Region;
  setRegion: (r: Region) => void;
  watched: readonly string[];
  toggle: (id: string) => void;
  open: (i: MarketInstrument) => void;
}) {
  const [focus, setFocus] = useState(""),
    [compare, setCompare] = useState(""),
    [relative, setRelative] = useState(false),
    [range, setRange] = useState<Range>("1M"),
    [full, setFull] = useState(false);
  const trends = useQuoteTrends(quotes, true);
  const q = quotes.find((v) => v.instrument.id === focus) ?? quotes[0];
  const other = quotes.find((v) => v.instrument.id === compare && q !== v);
  const main = useSeries(q, q && trends.get(q.instrument.id), range);
  const second = useSeries(other, other && trends.get(other.instrument.id), range);
  const percent = !!other || relative;
  const chart = useMemo(
    () =>
      alignPrices(
        (q ? [q, ...(other ? [other] : [])] : []).map((quote, i) => {
          const points = (i ? second : main).points ?? [];
          return {
            name: marketInstrumentName(quote.instrument),
            points: range === "5D" ? points.slice(-5) : points,
          };
        }),
        percent,
      ),
    [q, other, main.points, second.points, percent, range],
  );
  const busy = main.loading || (other && second.loading);
  const panel = q ? (
    <section className="ma-focus">
      <div className="ma-between">
        <div>
          <h2>
            {marketInstrumentName(q.instrument)}{" "}
            <small>
              {q.instrument.symbol} · {q.instrument.currency}
            </small>
          </h2>
          <div className="ma-price">
            <strong>{price(q.price)}</strong>
            <span className={tone(q.changePercent)}>{signed(q.changePercent)}</span>
          </div>
        </div>
        {!full && (
          <div className="ma-tabs">
            <Button variant="ghost" size="sm" onClick={() => open(q.instrument)}>
              查看详情
              <ChevronRight size={14} />
            </Button>
            <Button
              variant="ghost"
              className="ui-icon-btn"
              aria-label="全屏走势"
              onClick={() => setFull(true)}
            >
              <Maximize2 size={16} />
            </Button>
          </div>
        )}
      </div>
      <div className="ma-between ma-chart-options">
        <nav className="ma-tabs" aria-label="走势区间">
          {(["5D", "1M", "3M", "6M", "1Y", "3Y"] as const).map((r) => (
            <Button
              key={r}
              variant="ghost"
              size="sm"
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {r === "1M" ? "20日" : r === "5D" ? "5日" : r}
            </Button>
          ))}
        </nav>
        <div className="ma-tabs">
          <Button
            size="sm"
            variant="ghost"
            aria-label="切换价格与收益率"
            aria-pressed={percent}
            disabled={!!other}
            onClick={() => setRelative(!relative)}
          >
            {percent ? "收益率" : "价格"}
          </Button>
          <select
            aria-label="添加对比"
            value={other?.instrument.id ?? ""}
            onChange={(e) => setCompare(e.target.value)}
          >
            <option value="">{other ? "移除对比" : "＋ 对比"}</option>
            {quotes
              .filter((v) => v !== q)
              .map((v) => (
                <option key={v.instrument.id} value={v.instrument.id}>
                  {marketInstrumentName(v.instrument)}
                </option>
              ))}
          </select>
        </div>
      </div>
      {chart.dates.length >= 2 ? (
        <>
          <SeriesChart {...chart} label="收盘价走势" unit={percent ? "%" : ""} />
          {other && <SeriesLegend lines={chart.lines} unit="%" />}
        </>
      ) : (
        <div className="ma-timeseries ma-centered">
          {busy ? "正在加载走势…" : other ? "共同交易日不足" : "暂无历史收盘价"}
        </div>
      )}
      <div className="ma-between">
        <DataStamp quality={q.quality} source={q.source} at={q.receivedAt} />
        <small>
          {main.cached || second.cached ? "历史缓存 · " : ""}
          {other ? "共同交易日 · " : ""}
          {percent ? "本币区间涨跌" : "收盘价"}
          {chart.dates.length ? " · " + chart.dates.at(-1) : ""}
        </small>
      </div>
    </section>
  ) : (
    <div className="ma-timeseries ma-centered">该市场暂无报价</div>
  );
  return (
    <div className="ma-overview-grid ma-desk">
      {full ? (
        <Dialog open className="ma-chart-dialog" title="行情走势" onClose={() => setFull(false)}>
          {panel}
        </Dialog>
      ) : (
        panel
      )}
      <aside className="ma-assets" aria-label="全球主要资产">
        <nav className="ma-tabs" aria-label="市场区域">
          {(Object.keys(regions) as Region[]).map((r) => (
            <Button
              key={r}
              variant="ghost"
              size="sm"
              aria-pressed={r === region}
              onClick={() => {
                setRegion(r);
                setFocus("");
                setCompare("");
              }}
            >
              {regions[r]}
            </Button>
          ))}
        </nav>
        <div className="ma-quote-grid" key={region}>
          {quotes.map((quote) => {
            const id = quote.instrument.id;
            return (
              <QuoteCard
                key={id}
                quote={quote}
                trend={trends.get(id)}
                selected={quote === q}
                watched={watched.includes(id)}
                onSelect={() => {
                  setFocus(id);
                  if (compare === id) setCompare("");
                }}
                onWatch={() => toggle(id)}
              />
            );
          })}
        </div>
      </aside>
    </div>
  );
}
