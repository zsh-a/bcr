import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  WorkspaceTrigger,
  Button,
  EmptyState,
  Spinner,
  useLocationSearch,
  useNavigation,
  useRuntimeActivity,
} from "@bcr/react";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import type { MarketInstrument, MarketRankingItem, MarketSectorPulse } from "@bcr/market-data";
import { ChevronRight, Info, RefreshCw } from "lucide-react";
import { Focus } from "./overview/Focus";
import { createDemoSnapshot, createDemoMarketLandscape } from "@bcr/market-data";
import { useFeed } from "./data/useFeed";
import { atlasService, landscapeService } from "./data/marketServices";
import { SourceSettings } from "./components/SourceSettings";
import { BreadthSummary } from "./overview/BreadthSummary";
import { DataStamp } from "./components/DataStamp";
import { RankingList } from "./overview/RankingList";
import { SectorDetail } from "./sectors/SectorDetail";
import { SectorMap } from "./sectors/SectorMap";
import { SectorView } from "./sectors/SectorView";
import { WatchView } from "./watchlists/WatchView";
import { MarketSearch } from "./search/MarketSearch";
import { StockDetail } from "./instrument/StockDetail";
import { useMarketDiscovery } from "./search/useMarketDiscovery";
import { useMarketWatchlists } from "./watchlists/useMarketWatchlists";
import "./styles.css";

const BreadthView = lazy(() => import("./breadth/BreadthView"));
const MacroView = lazy(() => import("./macro/MacroWorkspace"));
const Pulse = lazy(() => import("./overview/EconomicPulse"));
const Rotation = lazy(() => import("./sectors/Rotation"));
const VIEWS = [
  { id: "overview", label: "市场概览" },
  { id: "sectors", label: "行业洞察" },
  { id: "macro", label: "宏观研究" },
  { id: "watchlist", label: "自选" },
] as const;
type MarketView = (typeof VIEWS)[number]["id"] | "breadth";
const empty = [] as const;
export function App() {
  const [demo, setDemo] = useState(false);
  return <Workspace key={String(demo)} demo={demo} onDemo={() => setDemo(!demo)} />;
}
function Workspace({ demo, onDemo }: { demo: boolean; onDemo: () => void }) {
  const active = useRuntimeActivity();
  const navigation = useNavigation(),
    params = new URLSearchParams(useLocationSearch());
  const view: MarketView =
    params.get("view") === "breadth"
      ? "breadth"
      : (VIEWS.find((v) => v.id === params.get("view"))?.id ?? "overview");
  const layer =
    view === "breadth" ? "breadth" : view === "sectors" ? (params.get("layer") ?? "map") : "map";
  const needAtlas = view === "overview" || view === "watchlist";
  const needLand = view === "overview" || (view === "sectors" && layer !== "rotation");
  const atlas = useFeed(atlasService, needAtlas && !demo, 60000);
  const land = useFeed(landscapeService, needLand && !demo, 120000);
  const samples = useMemo(
    () => (demo ? { atlas: createDemoSnapshot(), land: createDemoMarketLandscape() } : null),
    [demo],
  );
  const snapshot = samples?.atlas ?? atlas.snapshot;
  const landscape = samples?.land ?? land.snapshot;
  const refreshing = atlas.refreshing || land.refreshing;
  const missing = [
    needAtlas && !snapshot ? "资产行情" : "",
    needLand && !landscape ? "行业数据" : "",
  ]
    .filter(Boolean)
    .join("、");
  const refresh = () => Promise.all([atlas.refresh(), land.refresh()]);
  const discovery = useMarketDiscovery(
    snapshot?.quotes ?? empty,
    snapshot?.futures ?? empty,
    active && view !== "macro",
    demo,
  );
  const {
    allQuotes,
    region,
    searchingQuote,
    quoteError,
    searchRef,
    setRegion,
    setSearchOpen,
    selectSearchResult,
  } = discovery;
  const lists = useMarketWatchlists();
  const { activeGroup, toggleWatch } = lists;
  const [sector, setSector] = useState<MarketSectorPulse | null>(null),
    [sourceOpen, setSourceOpen] = useState(false);
  useEffect(() => {
    if (!active) {
      setSector(null);
      setSourceOpen(false);
    }
  }, [active]);
  const stockId = view === "macro" ? null : params.get("instrument"),
    stockOpen = stockId !== null;
  const stockQuote = allQuotes.find((q) => q.instrument.id === stockId);

  const openInstrument = async (instrument: MarketInstrument, ranking?: MarketRankingItem) => {
    setSector(null);
    const current = new URLSearchParams(params);
    current.set("instrument", instrument.id);
    navigation.navigate("/markets?" + current.toString());
    const existing = allQuotes.find((q) => q.instrument.id === instrument.id);
    if (existing) {
      setSearchOpen(false);
      discovery.setQuoteError(null);
      return;
    }
    const fallback =
      ranking && landscape
        ? {
            instrument,
            price: ranking.price,
            change: 0,
            changePercent: ranking.changePercent,
            previousClose: null,
            high: null,
            low: null,
            volume: null,
            amount: ranking.amount,
            receivedAt: landscape.receivedAt,
            sourceTimestamp: null,
            quality: landscape.quality === "partial" ? ("delayed" as const) : landscape.quality,
            source: landscape.provider,
            sparkline: [],
          }
        : undefined;
    await selectSearchResult({ instrument, providerType: "stock" }, fallback);
  };
  const closeStock = () => {
    const current = new URLSearchParams(params);
    current.delete("instrument");
    navigation.navigate("/markets?" + current.toString(), true);
  };
  const moveView = (next: MarketView, sub = "") => {
    setSector(null);
    setSearchOpen(false);
    navigation.navigate(`/markets?view=${next}${sub}`);
  };
  const visibleQuotes = [...(snapshot?.quotes ?? []), ...(snapshot?.futures ?? [])].filter(
    (q) => region === "ALL" || q.instrument.market === region,
  );
  const switchMode = () => {
    if (stockOpen) closeStock();
    onDemo();
  };
  return (
    <div className="market-atlas" data-view={view}>
      <header className="ma-header">
        <div className="ma-wordmark">
          <WorkspaceTrigger />
          <b>Market</b>
        </div>
        <nav className="ma-view-nav" aria-label="Market 视图">
          {VIEWS.map((item) => (
            <Button
              key={item.id}
              variant="ghost"
              aria-current={
                (view === "breadth" ? "sectors" : view) === item.id ? "page" : undefined
              }
              onClick={() => moveView(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </nav>
        <MarketSearch
          macro={view === "macro"}
          discovery={discovery}
          onOpen={openInstrument}
          sectors={landscape?.sectors ?? empty}
          onSector={setSector}
          demo={demo}
        />
        <div className="ma-header-actions" hidden={view === "macro"}>
          <Button
            variant="ghost"
            className="ui-icon-btn"
            aria-label="数据来源与市场时段"
            onClick={() => setSourceOpen(true)}
          >
            <Info size={16} />
          </Button>
          {(needLand || needAtlas) && !demo && (
            <Button
              variant="ghost"
              className="ma-refresh ui-icon-btn"
              aria-label="刷新行情"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? <Spinner size="sm" /> : <RefreshCw size={16} />}
            </Button>
          )}
        </div>
      </header>
      <main
        key={view + layer}
        className={`ma-content${view === "macro" ? " ma-content-macro" : ""}`}
      >
        {view === "macro" && (
          <Suspense
            fallback={
              <p className="ma-operation" role="status">
                <Spinner size="sm" />
                正在加载全球宏观数据…
              </p>
            }
          >
            <MacroView />
          </Suspense>
        )}
        {(view === "sectors" || view === "breadth") && (
          <nav className="ma-tabs ma-subnav" aria-label="行业分析">
            {(
              [
                ["map", "行业全景"],
                ["flow", "资金流向"],
                ["rotation", "行业轮动"],
                ["breadth", "历史宽度"],
              ] as const
            ).map(([id, title]) => (
              <Button
                variant="ghost"
                key={id}
                aria-pressed={layer === id}
                onClick={() =>
                  moveView(
                    id === "breadth" ? "breadth" : "sectors",
                    id === "map" || id === "breadth" ? "" : "&layer=" + id,
                  )
                }
              >
                {title}
              </Button>
            ))}
          </nav>
        )}
        {demo && (needLand || needAtlas || view === "sectors") ? (
          <div className="ma-notice">
            示例行情 · 仅供体验
            <Button size="sm" variant="ghost" onClick={switchMode}>
              退出演示
            </Button>
          </div>
        ) : (
          missing && (
            <div className="ma-notice" role="status">
              {refreshing ? (
                <>
                  <Spinner size="sm" />
                  正在获取{missing}…
                </>
              ) : (
                <>{missing}暂不可用</>
              )}
              <Button size="sm" variant="ghost" onClick={switchMode}>
                查看演示
              </Button>
            </div>
          )
        )}
        {view === "overview" && snapshot && (
          <Focus
            quotes={visibleQuotes}
            region={region}
            setRegion={setRegion}
            watched={activeGroup.instrumentIds}
            toggle={toggleWatch}
            open={openInstrument}
          />
        )}
        {view === "sectors" && needLand && !landscape && !refreshing && (
          <EmptyState
            title="尚未取得行业快照"
            description="可刷新行情，或在历史宽度中打开本机冻结快照。"
            action={<Button onClick={() => moveView("breadth")}>选择快照</Button>}
          />
        )}
        {view === "overview" && !snapshot && !atlas.error && (
          <div className="ma-skeleton" aria-label="正在加载主要资产">
            <Spinner />
          </div>
        )}
        {view === "overview" && !snapshot && atlas.error && (
          <Suspense fallback={<Spinner />}>
            <Pulse onOpen={() => moveView("macro")} />
          </Suspense>
        )}
        {view === "overview" && landscape && (
          <>
            <BreadthSummary snapshot={landscape} />
            <div className="ma-overview-grid">
              <section>
                <div className="ma-section-heading">
                  <h2>行业动向</h2>
                  <Button variant="ghost" size="sm" onClick={() => moveView("sectors")}>
                    全部行业 <ChevronRight size={14} />
                  </Button>
                </div>
                <SectorMap
                  compactView
                  sectors={landscape.sectors.slice(0, 12)}
                  onSelect={setSector}
                />
                <DataStamp
                  source={landscape.provider}
                  quality={landscape.quality}
                  at={landscape.receivedAt}
                />
              </section>
              <RankingList
                snapshot={landscape}
                onOpen={(instrument, ranking) => void openInstrument(instrument, ranking)}
              />
            </div>
          </>
        )}
        {view === "sectors" && layer === "rotation" && (
          <Suspense fallback={<Spinner />}>
            <Rotation demo={demo} />
          </Suspense>
        )}
        {view === "sectors" && layer !== "rotation" && landscape && (
          <SectorView flow={layer === "flow"} snapshot={landscape} onSelect={setSector} />
        )}
        {view === "breadth" && (
          <Suspense
            fallback={
              <p className="ma-operation" role="status">
                <Spinner size="sm" />
                <span className="ma-operation-message">正在加载宽度分析…</span>
              </p>
            }
          >
            <BreadthView
              requestedSnapshot={params.get("snapshot")}
              requestedDate={params.get("date")}
            />
          </Suspense>
        )}
        {view === "watchlist" && (
          <WatchView
            model={lists}
            allQuotes={allQuotes}
            snapshot={snapshot}
            openInstrument={openInstrument}
            onSearch={() => searchRef.current?.focus()}
          />
        )}
      </main>
      <SectorDetail
        demo={demo}
        sector={active ? sector : null}
        onClose={() => setSector(null)}
        onOpen={(instrument, ranking) => void openInstrument(instrument, ranking)}
      />
      <StockDetail
        key={stockId}
        open={active && stockOpen}
        quote={stockQuote}
        loading={searchingQuote !== null || (!demo && !stockQuote && !quoteError)}
        error={stockQuote ? null : demo ? "此证券不在演示行情中" : quoteError}
        onClose={closeStock}
        watched={stockQuote ? activeGroup.instrumentIds.includes(stockQuote.instrument.id) : false}
        onWatch={() => {
          if (stockQuote) toggleWatch(stockQuote.instrument.id);
        }}
      />
      <SourceSettings
        open={active && sourceOpen}
        onClose={() => setSourceOpen(false)}
        demo={demo}
        onSwitch={switchMode}
        snapshot={snapshot}
        landscape={landscape}
        atlasError={atlas.error}
        landError={land.error}
      />
    </div>
  );
}
