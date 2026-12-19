import type { MarketAtlasSnapshot, MarketInstrument, QuoteSnapshot } from "@bcr/market-data";
import { Button, Input, EmptyState } from "@bcr/react";
import { Plus } from "lucide-react";
import { DataStamp } from "../components/DataStamp";
import { WatchRows } from "./WatchRows";
import type { useMarketWatchlists } from "./useMarketWatchlists";

export function WatchView({
  model,
  allQuotes,
  snapshot,
  openInstrument,
  onSearch,
}: {
  model: ReturnType<typeof useMarketWatchlists>;
  allQuotes: readonly QuoteSnapshot[];
  snapshot: MarketAtlasSnapshot | null;
  openInstrument: (instrument: MarketInstrument) => void;
  onSearch: () => void;
}) {
  const {
    watchlists,
    activeGroup,
    newGroupName,
    creatingGroup,
    setNewGroupName,
    setCreatingGroup,
    toggleWatch,
    moveWatch,
    selectGroup,
    createGroup,
  } = model;
  const watched = activeGroup.instrumentIds.flatMap((id) => {
    const quote = allQuotes.find((q) => q.instrument.id === id);
    return quote ? [quote] : [];
  });
  return (
    <section>
      <div className="ma-watchlist-groups">
        <nav aria-label="自选分组">
          {watchlists.groups.map((group) => (
            <Button
              key={group.id}
              variant="ghost"
              aria-pressed={activeGroup.id === group.id}
              onClick={() => selectGroup(group.id)}
            >
              {group.name}
              <small>{group.instrumentIds.length}</small>
            </Button>
          ))}
        </nav>
        <Button size="sm" variant="ghost" onClick={() => setCreatingGroup((v) => !v)}>
          <Plus size={16} />
          新建分组
        </Button>
      </div>
      {creatingGroup && (
        <form
          className="ma-new-group"
          onSubmit={(e) => {
            e.preventDefault();
            createGroup();
          }}
        >
          <Input
            autoFocus
            aria-label="分组名称"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="分组名称"
          />
          <Button type="submit" variant="primary" disabled={!newGroupName.trim()}>
            创建
          </Button>
          <Button onClick={() => setCreatingGroup(false)}>取消</Button>
        </form>
      )}
      <WatchRows
        quotes={watched}
        group={activeGroup.id}
        key={activeGroup.id}
        onMove={moveWatch}
        onOpen={(quote) => openInstrument(quote.instrument)}
        onWatch={toggleWatch}
      />
      {!activeGroup.instrumentIds.length && (
        <EmptyState
          title="开始整理你的研究标的"
          description="搜索证券，打开详情后加入当前自选分组。"
          action={<Button onClick={onSearch}>搜索证券</Button>}
        />
      )}
      {activeGroup.instrumentIds.length > watched.length && (
        <p className="ma-caption">
          {activeGroup.instrumentIds.length - watched.length}{" "}
          只证券尚未取得行情，可通过顶部搜索加载。
        </p>
      )}
      {snapshot && (
        <DataStamp source={snapshot.provider} quality={snapshot.quality} at={snapshot.receivedAt} />
      )}
    </section>
  );
}
