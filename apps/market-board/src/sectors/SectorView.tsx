import { useState } from "react";
import type { MarketLandscapeSnapshot, MarketSectorPulse } from "@bcr/market-data";
import { Button, EmptyState, Input } from "@bcr/react";
import { DataStamp } from "../components/DataStamp";
import { compact, tone, signed } from "../data/marketFormat";
import { SectorMap, metrics, sectorValue } from "./SectorMap";
import { Flow } from "./Flow";

export function SectorView({
  snapshot,
  onSelect,
  flow,
}: {
  snapshot: MarketLandscapeSnapshot;
  onSelect: (s: MarketSectorPulse) => void;
  flow: boolean;
}) {
  const [query, setQuery] = useState(""),
    [equal, setEqual] = useState(false),
    [metric, setMetric] = useState<keyof typeof metrics>("changePercent");
  const columns = {
    name: "行业",
    ...metrics,
    mainNetInflowPercent: "净流入占比",
    totalMarketCap: "总市值",
  };
  type Key = keyof typeof columns;
  const [sort, setSort] = useState<Key>(flow ? "mainNetInflow" : "changePercent"),
    [asc, setAsc] = useState(false);
  const sectors = snapshot.sectors.filter((s) =>
    (s.name + s.code).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const ordered = sectors.toSorted((a, b) => {
    const x = a[sort],
      y = b[sort];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return (
      (asc ? 1 : -1) * (typeof x === "string" ? x.localeCompare(String(y), "zh") : x - Number(y))
    );
  });
  return (
    <section>
      <div className="ma-sector-toolbar">
        <Input
          value={query}
          aria-label="搜索行业"
          placeholder="行业名称或代码"
          onChange={(e) => setQuery(e.target.value)}
        />
        {!flow && (
          <nav className="ma-tabs" aria-label="行业热力图">
            <select
              aria-label="面积权重"
              value={equal ? "equal" : "cap"}
              onChange={(e) => setEqual(e.target.value === "equal")}
            >
              <option value="cap">总市值</option>
              <option value="equal">等面积</option>
            </select>
            {(Object.keys(metrics) as (keyof typeof metrics)[]).map((k) => (
              <Button
                variant="ghost"
                size="sm"
                key={k}
                aria-pressed={k === metric}
                onClick={() => setMetric(k)}
              >
                {metrics[k]}
              </Button>
            ))}
          </nav>
        )}
      </div>
      {!sectors.length ? (
        <EmptyState title="没有匹配的行业" description="试试其他名称，或刷新行情。" />
      ) : flow ? (
        <Flow sectors={sectors} onSelect={onSelect} />
      ) : (
        <SectorMap sectors={sectors} onSelect={onSelect} metric={metric} equal={equal} />
      )}
      <div className="ma-between">
        <h2>行业明细 · {sectors.length}</h2>
        <DataStamp source={snapshot.provider} quality={snapshot.quality} at={snapshot.receivedAt} />
      </div>
      <div className="ma-matrix">
        <table>
          <thead>
            <tr>
              {(Object.keys(columns) as Key[]).map((k) => (
                <th key={k} aria-sort={sort !== k ? "none" : asc ? "ascending" : "descending"}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSort(k);
                      setAsc(sort === k ? !asc : false);
                    }}
                  >
                    {columns[k]}
                    {sort === k ? (asc ? " ↑" : " ↓") : ""}
                  </Button>
                </th>
              ))}
              <th>领涨股</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((s) => (
              <tr key={s.code}>
                <th>
                  <Button variant="ghost" onClick={() => onSelect(s)}>
                    {s.name}
                  </Button>
                </th>
                <td className={tone(s.changePercent)}>{signed(s.changePercent)}</td>
                <td className={tone(s.mainNetInflow)}>{compact(s.mainNetInflow)}</td>
                <td>{sectorValue(s, "turnoverRate")}</td>
                <td>{s.mainNetInflowPercent === null ? "—" : signed(s.mainNetInflowPercent)}</td>
                <td>{compact(s.totalMarketCap)}</td>
                <td>{s.leader?.name ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
