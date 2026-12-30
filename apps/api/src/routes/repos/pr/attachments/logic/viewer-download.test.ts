import { describe, expect, it } from "vitest";
import { createViewerDownload } from "./viewer-download";

describe("createViewerDownload", () => {
  it("ends with its request when no other waits on it", () => {
    const client = new AbortController();
    const never = new AbortController();
    const download = createViewerDownload(client.signal, never.signal);
    const letGo = download.hold();
    letGo();
    const isOpenBefore = !download.signal.aborted;

    client.abort();

    expect(isOpenBefore).toBe(true);
    expect(download.signal.aborted).toBe(true);
  });

  it("stays open for the requests waiting on it until the last lets go", () => {
    const client = new AbortController();
    const never = new AbortController();
    const download = createViewerDownload(client.signal, never.signal);
    const holds = [download.hold(), download.hold()];

    client.abort();
    const ended = holds.map((letGo) => {
      letGo();
      return download.signal.aborted;
    });

    expect(ended).toEqual([false, true]);
  });

  it("ends at its deadline whoever waits", () => {
    const client = new AbortController();
    const deadline = new AbortController();
    const download = createViewerDownload(client.signal, deadline.signal);
    download.hold();

    deadline.abort();

    expect(download.signal.aborted).toBe(true);
  });

  it("is over from the start for a request that already ended", () => {
    const never = new AbortController();
    const download = createViewerDownload(AbortSignal.abort(), never.signal);

    expect(download.signal.aborted).toBe(true);
  });
});
