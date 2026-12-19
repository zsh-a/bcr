import { useMemo, useState } from "react";
import { Button } from "@bcr/react";
import { ChevronRight } from "lucide-react";
import { bundledEconomicRepository as repo, queryEconomicTracks } from "@bcr/market-data/economy";
import { SeriesChart, SeriesLegend } from "../components/SeriesChart";
import { MATRIX_METRICS } from "../research/presets";
import { price } from "../data/marketFormat";
const countries = ["CHN", "USA", "JPN", "DEU", "GBR", "FRA"];
const label = (id: string) => repo.countries.find((c) => c.id === id)?.name ?? id;
export default function EconomicPulse({ onOpen }: { onOpen: () => void }) {
  const [metric, setMetric] = useState("cycle:inflation");
  const rows = useMemo(
    () =>
      MATRIX_METRICS.slice(1).map(([metricId, name, freq]) => ({
        metricId,
        name,
        freq,
        tracks: queryEconomicTracks(repo, {
          metricId,
          countries,
          range: ["2020-01-01", repo.maxDate],
          cutoff: repo.maxDate,
        }),
      })),
    [],
  );
  const row = rows.find((r) => r.metricId === metric)!;
  const chart = useMemo(() => {
    const tracks = row.tracks.filter((t) => t.reading).slice(0, 4);
    const dates = Array.from(new Set(tracks.flatMap((t) => t.plot.map((p) => p.date)))).sort();
    const lines = tracks.map((t) => {
      const data = new Map(t.plot.map((p) => [p.date, p.value]));
      return { name: label(t.series.country), values: dates.map((d) => data.get(d) ?? null) };
    });
    return { lines, dates };
  }, [row]);
  return (
    <section className="ma-pulse">
      <div className="ma-between">
        <h2>
          全球经济脉搏 <small>内置历史数据 · 非实时行情</small>
        </h2>
        <Button variant="ghost" onClick={onOpen}>
          宏观研究
          <ChevronRight size={16} />
        </Button>
      </div>
      <div className="ma-overview-grid ma-desk">
        <div className="ma-focus">
          <div className="ma-between">
            <h1>
              {row.name} <small>{row.freq} · %</small>
            </h1>
            <SeriesLegend lines={chart.lines} unit="%" />
          </div>
          <SeriesChart {...chart} label={row.name} unit="%" />
          <small>{[...new Set(row.tracks.map((t) => t.series.source.name))].join(" · ")}</small>
        </div>
        <div className="ma-assets ma-pulse-rows">
          {rows.map((r) => (
            <button
              type="button"
              key={r.metricId}
              onClick={() => setMetric(r.metricId)}
              aria-pressed={metric === r.metricId}
            >
              <b>{r.name}</b>
              <small>{r.freq}</small>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </div>
      <div className="ma-matrix">
        <table>
          <thead>
            <tr>
              <th>各经济体最新观测</th>
              {rows.map((r) => (
                <th key={r.metricId}>{r.name} (%)</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {countries.map((c) => (
              <tr key={c}>
                <th>{label(c)}</th>
                {rows.map((r) => {
                  const v = r.tracks.find((t) => t.series.country === c)?.reading;
                  return (
                    <td key={r.metricId} className={metric === r.metricId ? "current" : ""}>
                      {v?.value != null ? price(v.value) : "—"}
                      <small>{v?.period}</small>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
