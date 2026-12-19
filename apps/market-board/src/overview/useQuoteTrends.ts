import { createDemoHistory, type DataQuality, type QuoteSnapshot } from "@bcr/market-data";
import { useRuntimeActivity } from "@bcr/react";
import { useEffect, useRef, useState } from "react";
import { trendService } from "../data/marketServices";

export interface QuoteTrendResource {
  readonly series: {
    points: readonly { date: string; close: number }[];
    source: string;
    quality: DataQuality;
  } | null;
  readonly loading: boolean;
}

/** Only the visible region loads history; three bounded workers keep quote refresh responsive. */
export function useQuoteTrends(quotes: ReadonlyArray<QuoteSnapshot>, enabled: boolean) {
  const active = useRuntimeActivity();
  const currentQuotes = useRef(quotes);
  currentQuotes.current = quotes;
  const key = quotes.map((q) => `${q.instrument.id}:${q.quality}:${q.receivedAt}`).join("|");
  const [trends, setTrends] = useState<ReadonlyMap<string, QuoteTrendResource>>(new Map());

  useEffect(() => {
    if (!active || !enabled) return;
    const abort = new AbortController();
    const pending = currentQuotes.current.filter((quote) => quote.quality !== "demo");
    setTrends((previous) => {
      const next = new Map<string, QuoteTrendResource>();
      for (const quote of currentQuotes.current) {
        if (quote.quality === "demo") {
          const { bars, source, quality } = createDemoHistory(
            { instrument: quote.instrument, range: "1M", referencePrice: quote.price },
            [],
            quote.receivedAt,
          );
          next.set(quote.instrument.id, {
            series: { points: bars.slice(-20), quality, source },
            loading: false,
          });
          continue;
        }
        next.set(quote.instrument.id, {
          series: previous.get(quote.instrument.id)?.series ?? null,
          loading: true,
        });
      }
      return next;
    });
    let cursor = 0;
    const load = async () => {
      while (!abort.signal.aborted) {
        const quote = pending[cursor++];
        if (!quote) return;
        try {
          const series = await trendService.load(quote.instrument, abort.signal);
          if (abort.signal.aborted) return;
          setTrends((previous) => {
            const next = new Map(previous);
            next.set(quote.instrument.id, { series, loading: false });
            return next;
          });
        } catch (error) {
          if (!abort.signal.aborted) {
            console.error(error);
            setTrends((previous) =>
              new Map(previous).set(quote.instrument.id, { series: null, loading: false }),
            );
          }
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(3, pending.length) }, load));
    return () => abort.abort();
  }, [active, enabled, key]);

  return trends;
}
