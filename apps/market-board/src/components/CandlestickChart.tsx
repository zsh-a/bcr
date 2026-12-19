import { Button, EmptyState, Skeleton, Spinner } from "@bcr/react";
import type { MarketHistoryBar } from "@bcr/market-data";
import { useMemo, useState, type PointerEvent } from "react";

const WIDTH = 920;
const HEIGHT = 260;
const PRICE_TOP = 14;
const PRICE_BOTTOM = 196;
const VOLUME_TOP = 216;
const VOLUME_BOTTOM = 252;
const MAX_CANDLES = 112;

interface DisplayBar extends MarketHistoryBar {
  readonly firstDate: string;
}

function displayBars(input: ReadonlyArray<MarketHistoryBar>): ReadonlyArray<DisplayBar> {
  if (input.length <= MAX_CANDLES) return input.map((bar) => ({ ...bar, firstDate: bar.date }));
  const size = Math.ceil(input.length / MAX_CANDLES);
  const result: DisplayBar[] = [];
  for (let index = 0; index < input.length; index += size) {
    const group = input.slice(index, index + size);
    const first = group[0];
    const last = group.at(-1);
    if (first === undefined || last === undefined) continue;
    result.push({
      firstDate: first.date,
      date: last.date,
      timestamp: last.timestamp,
      open: first.open,
      close: last.close,
      high: Math.max(...group.map((bar) => bar.high)),
      low: Math.min(...group.map((bar) => bar.low)),
      volume: group.reduce((sum, bar) => sum + bar.volume, 0),
      amount: null,
    });
  }
  return result;
}

function compact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function value(value: number): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: value >= 1_000 ? 1 : value >= 100 ? 2 : 3,
  }).format(value);
}

export function CandlestickChart(props: {
  bars: ReadonlyArray<MarketHistoryBar>;
  loading: boolean;
  onRetry?: () => void;
}) {
  const [size, setSize] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const count = Math.min(size ?? props.bars.length, props.bars.length);
  const start = Math.max(0, props.bars.length - count - offset);
  const bars = useMemo(
    () => displayBars(props.bars.slice(start, start + count)),
    [props.bars, start, count],
  );
  const [hovered, setHovered] = useState<number | null>(null);
  const active = bars[hovered ?? bars.length - 1];
  const low = Math.min(...bars.map((bar) => bar.low));
  const high = Math.max(...bars.map((bar) => bar.high));
  const padding = Math.max((high - low) * 0.06, high * 0.002);
  const minimum = low - padding;
  const maximum = high + padding;
  const maxVolume = Math.max(...bars.map((bar) => bar.volume), 1);
  const step = WIDTH / Math.max(bars.length, 1);
  const candleWidth = Math.max(1.4, Math.min(6.5, step * 0.64));
  const y = (price: number) =>
    PRICE_TOP +
    ((maximum - price) / Math.max(maximum - minimum, 0.001)) * (PRICE_BOTTOM - PRICE_TOP);

  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void => {
    if (bars.length === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const relative = ((event.clientX - bounds.left) / bounds.width) * WIDTH;
    setHovered(Math.max(0, Math.min(bars.length - 1, Math.floor(relative / step))));
  };

  if (props.loading && bars.length === 0) {
    return (
      <div className="ma-candle-loading" aria-label="正在加载历史行情">
        <div className="ma-chart-placeholder" aria-hidden="true">
          {[35, 60, 45, 75, 50, 65, 40, 55].map((height, index) => (
            <Skeleton key={index} style={{ height: `${height}%` }} />
          ))}
        </div>
        <span className="ma-chart-loading-label">
          <Spinner size="sm" />
          正在加载历史行情
        </span>
      </div>
    );
  }

  if (bars.length === 0 || active === undefined) {
    return (
      <div className="ma-candle-empty">
        <EmptyState
          title="暂无历史行情"
          description="尝试其他时间区间，或重新连接数据源。"
          action={props.onRetry && <Button onClick={props.onRetry}>重新加载</Button>}
        />
      </div>
    );
  }

  return (
    <div className="ma-candle-wrap">
      {props.bars.length > 20 && (
        <div className="ma-tabs">
          <label>
            窗口 · {count} 日{" "}
            <input
              aria-label="K 线缩放"
              type="range"
              min={20}
              max={props.bars.length}
              value={count}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setOffset(0);
                setHovered(null);
              }}
            />
          </label>
          {count < props.bars.length && (
            <label>
              平移{" "}
              <input
                aria-label="K 线平移"
                type="range"
                min={0}
                max={props.bars.length - count}
                value={start}
                onChange={(e) => {
                  setOffset(props.bars.length - count - Number(e.target.value));
                  setHovered(null);
                }}
              />
            </label>
          )}
        </div>
      )}
      <div className="ma-candle-readout">
        <b>
          {active.firstDate === active.date ? active.date : `${active.firstDate} → ${active.date}`}
        </b>
        <span>O {value(active.open)}</span>
        <span>H {value(active.high)}</span>
        <span>L {value(active.low)}</span>
        <span>C {value(active.close)}</span>
        <span>VOL {compact(active.volume)}</span>
      </div>
      <svg
        className="ma-candle-chart"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${bars.length} historical candlesticks`}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHovered(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const lineY = PRICE_TOP + ratio * (PRICE_BOTTOM - PRICE_TOP);
          return <line key={ratio} x1="0" x2={WIDTH} y1={lineY} y2={lineY} className="grid" />;
        })}
        {bars.map((bar, index) => {
          const center = index * step + step / 2;
          const open = y(bar.open);
          const close = y(bar.close);
          const direction = bar.close === bar.open ? "flat" : bar.close > bar.open ? "up" : "down";
          const volumeHeight = (bar.volume / maxVolume) * (VOLUME_BOTTOM - VOLUME_TOP);
          return (
            <g key={`${bar.date}:${index}`} className={direction}>
              <line x1={center} x2={center} y1={y(bar.high)} y2={y(bar.low)} className="wick" />
              <rect
                x={center - candleWidth / 2}
                y={Math.min(open, close)}
                width={candleWidth}
                height={Math.max(1.25, Math.abs(close - open))}
                className="body"
              />
              <rect
                x={center - candleWidth / 2}
                y={VOLUME_BOTTOM - volumeHeight}
                width={candleWidth}
                height={Math.max(0.75, volumeHeight)}
                className="volume"
              />
            </g>
          );
        })}
        {hovered !== null && (
          <line
            x1={hovered * step + step / 2}
            x2={hovered * step + step / 2}
            y1="0"
            y2={HEIGHT}
            className="crosshair"
          />
        )}
      </svg>
    </div>
  );
}
