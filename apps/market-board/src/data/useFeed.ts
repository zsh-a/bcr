import { useCallback, useEffect, useRef, useState } from "react";
import { useRuntimeActivity } from "@bcr/react";
import type { DataQuality } from "@bcr/market-data";

// Fixtures must never appear as a loading or offline state.
export function useFeed<
  T extends { quality: DataQuality; receivedAt: number; errors: readonly string[] },
>(service: { load(signal: AbortSignal): Promise<T> }, enabled: boolean, interval: number) {
  const active = useRuntimeActivity();
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(enabled);
  const current = useRef<AbortController | null>(null);
  const last = useRef(0);
  const refresh = useCallback(async () => {
    if (!enabled || !active) return;
    current.current?.abort();
    const started = Date.now();
    const request = new AbortController();
    current.current = request;
    setRefreshing(true);
    try {
      const data = await service.load(request.signal);
      if (request.signal.aborted) return;
      last.current = started;
      setSnapshot(data.quality === "demo" ? null : data);
      setError(data.quality === "demo" ? data.errors.join(" · ") || "暂时无法取得行情" : "");
    } catch (e) {
      if (!request.signal.aborted) {
        setSnapshot(null);
        setError(String(e));
      }
    } finally {
      if (!request.signal.aborted) setRefreshing(false);
    }
  }, [enabled, active, service]);
  useEffect(() => {
    if (!active || !enabled) {
      setRefreshing(false);
      return;
    }
    const update = () => {
      if (!document.hidden && Date.now() - last.current >= interval) void refresh();
    };
    void refresh();
    const timer = window.setInterval(update, interval);
    document.addEventListener("visibilitychange", update);
    return () => {
      current.current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled, active, refresh, interval]);
  return { snapshot, refreshing, error, refresh };
}
