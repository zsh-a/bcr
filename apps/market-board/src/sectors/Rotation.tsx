import { useEffect, useState } from "react";
import { Button, useRuntimeActivity } from "@bcr/react";
import { useResearchPalette } from "../research/useResearchPalette";
import { rotationData } from "./rotationData";
const template = "日期,基准,银行,医药,电子,能源,消费,制造";
function example() {
  return rotationData(
    [
      template,
      ...Array.from({ length: 90 }, (_, i) => {
        const date = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
        return [
          date,
          100,
          ...Array.from(
            { length: 6 },
            (_, j) => 100 + 5 * Math.sin((i + j * 7) / 7) + 2 * Math.cos(i / 4 + j),
          ),
        ].join(",");
      }),
    ].join("\n"),
  );
}
export default function Rotation({ demo }: { demo: boolean }) {
  const [data, setData] = useState(() => (demo ? example() : null)),
    [source, setSource] = useState(""),
    [error, setError] = useState("");
  const [frame, setFrame] = useState(data ? data.dates.length - 1 : 0),
    [playing, setPlaying] = useState(false);
  const active = useRuntimeActivity();
  const palette = useResearchPalette();
  const last = (data?.dates.length ?? 1) - 1;
  useEffect(() => {
    if (!playing || !active) return;
    if (frame >= last) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setFrame(frame + 1), 300);
    return () => clearTimeout(timer);
  }, [frame, playing, last, active]);
  const span = (k: "x" | "y") =>
    Math.max(
      0.1,
      ...(data?.series.map((s) =>
        s.points.reduce((m, p) => Math.max(m, Math.abs(p[k] - 100)), 0),
      ) ?? []),
    );
  const dx = span("x"),
    dy = span("y");
  const X = (n: number) => 50 + (41 * (n - 100)) / dx,
    Y = (n: number) => 50 - (39 * (n - 100)) / dy;
  return (
    <section>
      <div className="ma-between">
        <h2>相对强度与动量</h2>
        <div className="ma-tabs">
          <a
            className="ui-btn ui-btn-ghost"
            download="行业收盘价.csv"
            href={"data:text/csv;charset=utf-8," + encodeURIComponent("\ufeff" + template + "\n")}
          >
            下载表头
          </a>
          <label className="ui-btn ui-btn-primary ma-upload">
            导入收盘价
            <input
              aria-label="导入收盘价"
              type="file"
              accept=".csv"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = "";
                setPlaying(false);
                try {
                  if (file.size > 4e6) throw Error("文件不能超过 4 MB");
                  const next = rotationData(await file.text());
                  setData(next);
                  setFrame(next.dates.length - 1);
                  setError("");
                  setSource(file.name);
                } catch (e) {
                  setError(String(e));
                }
              }}
            />
          </label>
        </div>
      </div>
      {error && (
        <p className="ma-error" role="alert">
          {error}
        </p>
      )}
      {data ? (
        <>
          <div className="ma-between">
            <span>
              {source || "合成轨迹演示"} · 相对 {data.benchmark} · {data.dates[frame]}
            </span>
            <div className="ma-tabs">
              <Button
                disabled={!last}
                onClick={() => {
                  if (frame === last) setFrame(0);
                  setPlaying(!playing);
                }}
              >
                {playing ? "暂停" : "回放"}
              </Button>
              <input
                type="range"
                min={0}
                max={last}
                value={frame}
                aria-label="轮动时间轴"
                onChange={(e) => {
                  setPlaying(false);
                  setFrame(Number(e.target.value));
                }}
              />
            </div>
          </div>
          <div className="ma-plane">
            <span>改善 · 动量 ↑</span>
            <span>领先</span>
            <span>落后</span>
            <span>转弱 · 强度 →</span>
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              role="img"
              aria-label="以 100 为中心的行业相对强度与动量轨迹"
            >
              {data.series.map((s, i) => {
                const points = s.points.slice(Math.max(0, frame - 10), frame + 1);
                return (
                  <g key={s.name} stroke={palette.colors[i % 6]} fill="none">
                    {points.slice(1).map((p, j) => (
                      <line
                        key={j}
                        x1={X(points[j]!.x)}
                        y1={Y(points[j]!.y)}
                        x2={X(p.x)}
                        y2={Y(p.y)}
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={2.5}
                        opacity={(j + 1) / points.length}
                      />
                    ))}
                  </g>
                );
              })}
            </svg>
            {data.series.map((s, i) => {
              const p = s.points[frame]!;
              return (
                <b
                  className="ma-rrg"
                  key={s.name}
                  style={{
                    left: X(p.x) + "%",
                    top: Y(p.y) + "%",
                    borderColor: palette.colors[i % 6],
                  }}
                >
                  {s.name}
                </b>
              );
            })}
          </div>
          <div className="ma-legend">
            {data.series.map((s, i) => (
              <span key={s.name}>
                <i style={{ background: palette.colors[i % 6] }} />
                {s.name} {s.points[frame]!.x.toFixed(2)} / {s.points[frame]!.y.toFixed(2)}
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="ma-import">
          <h2>从行业指数收盘价开始</h2>
          <p>当前行情源只提供行业截面。导入本机 CSV，即可查看各行业相对基准的移动轨迹。</p>
          <code>{template}</code>
          <p>按共同交易日升序排列，日期格式 YYYY-MM-DD。至少 25 日，最多 12 个行业。</p>
        </div>
      )}
      <p className="ma-caption">
        强度 = 行业与基准的价格比 ÷ 该比值的 20 日均值 × 100；动量 = 当日强度 ÷ 5 日前强度 ×
        100。两轴中心均为 100，尾迹最多 10 日。导入仅在本页有效。
      </p>
    </section>
  );
}
