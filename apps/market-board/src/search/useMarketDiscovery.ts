import type {
  MarketInstrument,
  MarketRegion,
  MarketSearchResult,
  QuoteSnapshot,
} from "@bcr/market-data";
import { listKnownInstruments } from "@bcr/market-data";
import { useLocationSearch } from "@bcr/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { marketProvider } from "../data/marketServices";
import { useInstrumentSearch } from "./useInstrumentSearch";

const INSTRUMENTS_KEY = "bcr.market-atlas.instruments.v1";

function initialInstruments(): ReadonlyArray<MarketInstrument> {
  try {
    const saved = localStorage.getItem(INSTRUMENTS_KEY);
    return saved === null ? [] : (JSON.parse(saved) as ReadonlyArray<MarketInstrument>);
  } catch {
    return [];
  }
}

/** Owns global instrument discovery, route selection, and the recent-instrument shelf. */
export function useMarketDiscovery(
  quotes: ReadonlyArray<QuoteSnapshot>,
  futures: ReadonlyArray<QuoteSnapshot>,
  enabled = true,
  demo = false,
) {
  const [region, setRegion] = useState<MarketRegion | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchCursor, setSearchCursor] = useState(0);
  const [searchingQuote, setSearchingQuote] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [savedInstruments, setSavedInstruments] =
    useState<ReadonlyArray<MarketInstrument>>(initialInstruments);
  const [customQuotes, setCustomQuotes] = useState<ReadonlyArray<QuoteSnapshot>>([]);
  const routeInstrumentId = new URLSearchParams(useLocationSearch()).get("instrument");
  const appliedRouteRef = useRef("");
  const searchRef = useRef<HTMLInputElement>(null);
  const search = useInstrumentSearch(enabled && !demo ? query : "");
  const quoteRequest = useRef(0);
  const allQuotes = useMemo(() => {
    const seen = new Set<string>();
    return [...quotes, ...futures, ...customQuotes].filter((quote) => {
      if (seen.has(quote.instrument.id)) return false;
      seen.add(quote.instrument.id);
      return true;
    });
  }, [customQuotes, futures, quotes]);

  useEffect(() => {
    if (!routeInstrumentId) {
      appliedRouteRef.current = "";
      return;
    }
    if (demo || !enabled || appliedRouteRef.current === routeInstrumentId) return;
    const existing = allQuotes.find((quote) => quote.instrument.id === routeInstrumentId);
    if (existing !== undefined) {
      appliedRouteRef.current = routeInstrumentId;
      setRegion("ALL");
      return;
    }
    const known = listKnownInstruments().find((item) => item.instrument.id === routeInstrumentId);
    if (known === undefined) {
      setQuoteError("无法识别该证券，请通过搜索重新打开");
      return;
    }
    appliedRouteRef.current = routeInstrumentId;
    void marketProvider
      .loadQuote(known.instrument)
      .then((quote) => {
        setCustomQuotes((items) => [
          ...items.filter((item) => item.instrument.id !== known.instrument.id),
          quote,
        ]);
        setRegion("ALL");
      })
      .catch((error) => setQuoteError(error instanceof Error ? error.message : String(error)));
  }, [allQuotes, routeInstrumentId, enabled]);

  useEffect(() => {
    try {
      localStorage.setItem(INSTRUMENTS_KEY, JSON.stringify(savedInstruments));
    } catch {
      // Recently opened instruments remain available for this session.
    }
  }, [savedInstruments]);

  useEffect(() => {
    if (demo || !enabled) return;
    let cancelled = false;
    void Promise.allSettled(
      savedInstruments.map((instrument) => marketProvider.loadQuote(instrument)),
    ).then((results) => {
      if (cancelled) return;
      const restored = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : [],
      );
      setCustomQuotes((items) => [
        ...items,
        ...restored.filter(
          (row) => !items.some((item) => item.instrument.id === row.instrument.id),
        ),
      ]);
    });
    return () => {
      cancelled = true;
    };
    // Restore the persisted discovery shelf once; quote refresh is explicit after that.
  }, [enabled]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === "/" && target?.tagName !== "INPUT" && target?.tagName !== "TEXTAREA") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);

  const selectSearchResult = async (
    result: MarketSearchResult,
    fallbackQuote?: QuoteSnapshot,
  ): Promise<void> => {
    const existing = allQuotes.find((quote) => quote.instrument.id === result.instrument.id);
    appliedRouteRef.current = result.instrument.id;
    const current = ++quoteRequest.current;
    setSearchingQuote(result.instrument.id);
    setQuoteError(null);
    try {
      const quote =
        demo && fallbackQuote
          ? fallbackQuote
          : await marketProvider.loadQuote(result.instrument).catch((error: unknown) => {
              if (existing !== undefined) return existing;
              if (fallbackQuote !== undefined) return fallbackQuote;
              throw error;
            });
      if (quoteRequest.current !== current) return;
      setCustomQuotes((items) => [
        ...items.filter((item) => item.instrument.id !== result.instrument.id),
        quote,
      ]);
      if (!demo)
        setSavedInstruments((items) =>
          [...items.filter((item) => item.id !== result.instrument.id), result.instrument].slice(
            -24,
          ),
        );
      setRegion("ALL");
      setQuery("");
      setSearchOpen(false);
    } catch (error) {
      if (quoteRequest.current === current)
        setQuoteError(error instanceof Error ? error.message : String(error));
    } finally {
      if (quoteRequest.current === current) setSearchingQuote(null);
    }
  };

  return {
    allQuotes,
    region,
    query,
    searchOpen,
    searchCursor,
    searchingQuote,
    quoteError,
    searchRef,
    search,
    setRegion,
    setQuery,
    setSearchOpen,
    setSearchCursor,
    setQuoteError,
    selectSearchResult,
  } as const;
}
