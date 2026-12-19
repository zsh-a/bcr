import { useEffect, useRef } from "react";
import { init, use, type EChartsType } from "echarts/core";
import { LineChart } from "echarts/charts";
import { TooltipComponent, GridComponent, DataZoomComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import type { Line } from "./chartData";
import { useResearchPalette } from "../research/useResearchPalette";
import { price } from "../data/marketFormat";
use([LineChart, GridComponent, DataZoomComponent, TooltipComponent, SVGRenderer]);

export function SeriesChart({
  lines,
  dates,
  label,
  unit = "",
}: {
  lines: Line[];
  dates: string[];
  label: string;
  unit?: string;
}) {
  const host = useRef<HTMLDivElement>(null),
    chart = useRef<EChartsType | null>(null);
  const cursor = useRef(-1);
  const palette = useResearchPalette();
  useEffect(() => {
    const element = host.current!;
    const instance = init(element, undefined, { renderer: "svg" });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(element);
    chart.current = instance;
    return () => {
      resize.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    const { text, muted, surface, border, colors } = palette;
    const short = dates[0]?.slice(0, 4) === dates.at(-1)?.slice(0, 4);
    const multi = lines.length > 1;
    cursor.current = -1;
    chart.current?.setOption(
      {
        animation: !matchMedia("(prefers-reduced-motion: reduce)").matches,
        animationDuration: 260,
        animationEasing: "cubicOut",
        grid: { left: 8, right: 8, top: 15, bottom: 38, containLabel: true },
        color: colors,
        tooltip: {
          renderMode: "richText",
          trigger: "axis",
          confine: true,
          backgroundColor: surface,
          borderColor: border,
          textStyle: { color: text, fontSize: 13 },
          valueFormatter: (v: unknown) => (typeof v === "number" ? price(v) + unit : "—"),
          axisPointer: { type: "cross", label: { backgroundColor: muted, color: surface } },
        },
        dataZoom: [
          {
            type: "inside",
            zoomOnMouseWheel: "ctrl",
            moveOnMouseMove: true,
            preventDefaultMouseMove: false,
            minValueSpan: 2,
          },
          {
            type: "slider",
            height: 14,
            bottom: 2,
            borderColor: "transparent",
            showDetail: false,
            brushSelect: false,
            handleSize: 12,
            backgroundColor: surface,
            fillerColor: colors[0] + "1a",
            minValueSpan: 2,
          },
        ],
        xAxis: {
          type: "category",
          boundaryGap: false,
          data: dates,
          axisTick: { show: false },
          axisLabel: {
            color: muted,
            hideOverlap: true,
            formatter: (v: string) => (short ? v.slice(5) : v.slice(0, 7)),
          },
          axisLine: { lineStyle: { color: border } },
        },
        yAxis: {
          scale: true,
          position: "right",
          splitNumber: 4,
          axisLabel: { color: muted, formatter: (v: number) => price(v) + unit },
          splitLine: { lineStyle: { color: border, type: "dashed" } },
        },
        series: lines.map((l, i) => ({
          name: l.name,
          type: "line",
          data: l.values,
          showSymbol: false,
          lineStyle: { width: i ? 1.75 : 2.25 },
          emphasis: { focus: "series" },
          areaStyle: multi
            ? undefined
            : {
                color: {
                  type: "linear",
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 1,
                  colorStops: [
                    { offset: 0, color: colors[0] + "52" },
                    { offset: 1, color: colors[0] + "02" },
                  ],
                },
              },
        })),
      },
      true,
    );
  }, [palette, lines, dates, unit]);
  return (
    <div
      className="ma-timeseries"
      ref={host}
      role="application"
      aria-label={label + "，左右键读数，双击还原"}
      tabIndex={0}
      onDoubleClick={() => chart.current?.dispatchAction({ type: "dataZoom", start: 0, end: 100 })}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          chart.current?.dispatchAction({ type: "hideTip" });
          return;
        }
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const end = dates.length - 1;
        cursor.current =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? end
              : Math.max(
                  0,
                  Math.min(
                    end,
                    (cursor.current < 0 ? end : cursor.current) + (e.key === "ArrowRight" ? 1 : -1),
                  ),
                );
        chart.current?.dispatchAction({
          type: "showTip",
          seriesIndex: 0,
          dataIndex: cursor.current,
        });
      }}
    />
  );
}
export function SeriesLegend({ lines, unit }: { lines: Line[]; unit: string }) {
  const { colors } = useResearchPalette();
  return (
    <div className="ma-legend">
      {lines.map((l, i) => {
        const v = l.values.findLast((v) => v !== null);
        return (
          <span key={i}>
            <i style={{ background: colors[i] }} />
            {l.name} <b>{v == null ? "—" : price(v) + unit}</b>
          </span>
        );
      })}
    </div>
  );
}
