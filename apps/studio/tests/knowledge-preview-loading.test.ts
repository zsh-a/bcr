import { afterEach, describe, expect, it, vi } from "vitest";
import { observePreviewVisibility } from "../src/knowledge/attachments/previewVisibility";
afterEach(() => vi.unstubAllGlobals());

describe("preview visibility", () => {
  it("waits for a nearby image, observes its scroll container, and only activates once", () => {
    let notify!: IntersectionObserverCallback;
    const root = {} as Element,
      element = { closest: () => root } as unknown as Element;
    const disconnect = vi.fn(),
      observe = vi.fn(),
      shown = vi.fn(),
      construct = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit) {
          notify = callback;
          construct(options);
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    const cleanup = observePreviewVisibility(element, shown);
    expect(observe).toHaveBeenCalledWith(element);
    expect(construct).toHaveBeenCalledWith({ root, rootMargin: "600px" });
    const entry = (isIntersecting: boolean) =>
      [{ target: element, isIntersecting }] as IntersectionObserverEntry[];
    notify(entry(false), {} as IntersectionObserver);
    expect(shown).not.toHaveBeenCalled();
    notify(entry(true), {} as IntersectionObserver);
    notify(entry(true), {} as IntersectionObserver);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("ignores callbacks after unmount and falls back when observers are unsupported", () => {
    let notify!: IntersectionObserverCallback;
    const element = { closest: () => null } as unknown as Element,
      shown = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    observePreviewVisibility(element, shown)();
    notify(
      [{ target: element, isIntersecting: true }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    );
    expect(shown).not.toHaveBeenCalled();
    vi.stubGlobal("IntersectionObserver", undefined);
    observePreviewVisibility(element, shown)();
    expect(shown).toHaveBeenCalledTimes(1);
  });
});
