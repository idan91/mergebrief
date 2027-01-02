// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AddressEventKinds } from "./types";
import {
  useChunkDeepLink,
  type UseChunkDeepLinkInput,
} from "./useChunkDeepLink";

const UNPARSED = { kind: AddressEventKinds.LINK_UNPARSED };

function stubAddress(ownLink?: string) {
  return {
    send: vi.fn(),
    isOwnLink: (link: string) => link === ownLink,
  };
}

/** Mounts the hook; a rerender changes only the fields it names. */
function mountDeepLink(initial: Partial<UseChunkDeepLinkInput>) {
  return renderHook(
    (changed: Partial<UseChunkDeepLinkInput>) => {
      // A new list each render, so only the once-per-brief guard stops a second scroll.
      const chunkIds = ["c1", "c2"];
      useChunkDeepLink({
        briefId: "brief-a",
        chunkIds,
        link: "c1",
        enabled: true,
        scrollToChunk: () => true,
        ...initial,
        ...changed,
      });
    },
    { initialProps: {} },
  );
}

describe("useChunkDeepLink", () => {
  it("scrolls once to the chunk the link names when the brief mounts", () => {
    const scrollToChunk = vi.fn(() => true);
    const { rerender } = mountDeepLink({ link: "c2", scrollToChunk });
    rerender({ briefId: "brief-a" });

    expect(scrollToChunk).toHaveBeenCalledTimes(1);
    expect(scrollToChunk).toHaveBeenCalledWith("c2");
  });

  it("ignores a link naming no chunk of this brief", () => {
    const scrollToChunk = vi.fn(() => true);
    mountDeepLink({ link: "c9", scrollToChunk });

    expect(scrollToChunk).not.toHaveBeenCalled();
  });

  it("does nothing without a link", () => {
    const scrollToChunk = vi.fn(() => true);
    mountDeepLink({ link: undefined, scrollToChunk });

    expect(scrollToChunk).not.toHaveBeenCalled();
  });

  it("stays stood down once a thread arrival has yielded to", () => {
    const scrollToChunk = vi.fn(() => true);
    const { rerender } = mountDeepLink({ enabled: false, scrollToChunk });
    rerender({ enabled: true });

    expect(scrollToChunk).not.toHaveBeenCalled();
  });

  it("waits for the chunk list to carry the id, then scrolls once", () => {
    const scrollToChunk = vi.fn(() => true);
    const { rerender } = mountDeepLink({
      chunkIds: ["c1"],
      link: "c2",
      scrollToChunk,
    });
    rerender({ chunkIds: ["c1", "c2"] });
    rerender({ chunkIds: ["c1", "c2", "c3"] });

    expect(scrollToChunk).toHaveBeenCalledTimes(1);
  });

  it("keeps the scroll for a later attempt when it could not be scheduled", () => {
    const refused = vi.fn(() => false);
    const scheduled = vi.fn(() => true);
    const { rerender } = mountDeepLink({ scrollToChunk: refused });
    rerender({ scrollToChunk: scheduled });
    rerender({ scrollToChunk: scheduled });

    expect(refused).toHaveBeenCalledTimes(1);
    expect(scheduled).toHaveBeenCalledTimes(1);
  });

  it("hands a line link to the line scroll, once", () => {
    const scrollToChunk = vi.fn(() => true);
    const scrollToLine = vi.fn(() => true);
    const { rerender } = mountDeepLink({
      link: "c1.R12-R20",
      scrollToChunk,
      scrollToLine,
    });
    rerender({ briefId: "brief-a" });

    expect(scrollToChunk).not.toHaveBeenCalled();
    expect(scrollToLine).toHaveBeenCalledTimes(1);
    expect(scrollToLine).toHaveBeenCalledWith({
      chunkId: "c1",
      side: "new",
      startLine: 12,
      endLine: 20,
    });
  });

  it("keeps a line scroll for later when it could not be scheduled", () => {
    const refused = vi.fn(() => false);
    const scheduled = vi.fn(() => true);
    const { rerender } = mountDeepLink({
      link: "c1.R12",
      scrollToLine: refused,
    });
    rerender({ scrollToLine: scheduled });
    rerender({ scrollToLine: scheduled });

    expect(refused).toHaveBeenCalledTimes(1);
    expect(scheduled).toHaveBeenCalledTimes(1);
  });

  it("ignores a link the page wrote itself", () => {
    const scrollToLine = vi.fn(() => true);
    mountDeepLink({
      link: "c1.R12",
      scrollToLine,
      address: stubAddress("c1.R12"),
    });

    expect(scrollToLine).not.toHaveBeenCalled();
  });

  it("scrolls again when the brief changes under the same link", () => {
    const scrollToChunk = vi.fn(() => true);
    const { rerender } = mountDeepLink({ scrollToChunk });
    rerender({ briefId: "brief-b" });

    expect(scrollToChunk).toHaveBeenCalledTimes(2);
  });

  it("drops an unparseable link from the URL, once per brief", () => {
    const scrollToChunk = vi.fn(() => true);
    const scrollToLine = vi.fn(() => true);
    const address = stubAddress();
    const { rerender } = mountDeepLink({
      link: "c1 R12",
      scrollToChunk,
      scrollToLine,
      address,
    });
    rerender({ briefId: "brief-a" });

    expect(address.send).toHaveBeenCalledTimes(1);
    expect(address.send).toHaveBeenCalledWith(UNPARSED);
    expect(scrollToChunk).not.toHaveBeenCalled();
    expect(scrollToLine).not.toHaveBeenCalled();

    rerender({ briefId: "brief-b" });

    expect(address.send).toHaveBeenCalledTimes(2);
  });

  it("drops an unparseable link even while a thread owns the arrival", () => {
    const address = stubAddress();
    mountDeepLink({ link: "c1/R12", enabled: false, address });

    expect(address.send).toHaveBeenCalledWith(UNPARSED);
  });

  it("leaves a parseable link it cannot scroll to yet in the URL", () => {
    const address = stubAddress();
    mountDeepLink({ link: "c9", address });

    expect(address.send).not.toHaveBeenCalled();
  });

  it("spends the one chance on the first link, not on a later one", () => {
    const scrollToChunk = vi.fn(() => true);
    const { rerender } = mountDeepLink({ link: "c1", scrollToChunk });
    rerender({ link: "c2" });

    expect(scrollToChunk).toHaveBeenCalledTimes(1);
    expect(scrollToChunk).toHaveBeenCalledWith("c1");
  });
});
