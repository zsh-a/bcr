import { bundledEconomicRepository as repo } from "@bcr/market-data/economy";
import { MACRO_EVENTS } from "@bcr/market-data/macro/events";
import { DEFAULT_ECONOMIES } from "../research/state";
import { eventWindow } from "../research/presentation";
export function searchEconomy(key: string) {
  const matches = (s: string) => s.toLowerCase().includes(key);
  const link = (label: string, type: string, p: Record<string, string>) => ({
    label,
    type,
    url: "/markets?view=macro&layer=research&" + new URLSearchParams(p),
  });
  return [
    ...repo.countries
      .filter((c) => matches(c.id + c.name + c.englishName))
      .slice(0, 3)
      .map((c) => link(c.name, "经济体", { countries: c.id, rFocus: c.id })),
    ...repo.metrics
      .filter((m) => matches(m.name + m.id))
      .slice(0, 4)
      .map((m) =>
        link(m.name, "指标", {
          rMetric: m.id,
          rPins: m.id,
          countries: [
            ...new Set([
              ...DEFAULT_ECONOMIES.filter((id) => m.countries.includes(id)),
              ...m.countries,
            ]),
          ]
            .slice(0, 4)
            .join(","),
        }),
      ),
    ...MACRO_EVENTS.filter((e) => matches(e.title))
      .slice(0, 3)
      .map((e) => {
        const [rFrom, rTo] = eventWindow(e, repo.minDate, repo.maxDate);
        return link(e.title, "事件", {
          rEvent: e.id,
          rFrom,
          rTo,
          rAsOf: "date",
          rDate: rTo,
          ...(e.countries.length ? { countries: e.countries.slice(0, 6).join(",") } : {}),
        });
      }),
  ];
}
