// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useIdleFileDownloads } from "./useIdleFileDownloads";

const FILES = ["/assets/brief.css", "/assets/brief.js"];

const fetchFile = vi.fn<typeof fetch>();
let readyState: DocumentReadyState;

beforeEach(() => {
  readyState = "complete";
  vi.spyOn(document, "readyState", "get").mockImplementation(() => readyState);
  fetchFile.mockImplementation(async () => new Response("body"));
  vi.stubGlobal("fetch", fetchFile);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchFile.mockReset();
});

function renderDownloads(queryClient = new QueryClient()) {
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  }
  return renderHook(({ files }) => useIdleFileDownloads(files), {
    initialProps: { files: FILES },
    wrapper,
  });
}

function settle(): Promise<void> {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function listRequested(): unknown[] {
  return fetchFile.mock.calls.map(([file]) => file);
}

describe("useIdleFileDownloads", () => {
  it("requests each file once at low priority", async () => {
    renderDownloads();
    await settle();

    expect(listRequested()).toEqual(FILES);
    for (const [, init] of fetchFile.mock.calls) {
      expect(init?.priority).toBe("low");
    }
  });

  it("requests nothing until the page has loaded", async () => {
    readyState = "interactive";
    renderDownloads();
    await settle();
    expect(fetchFile).not.toHaveBeenCalled();

    readyState = "complete";
    window.dispatchEvent(new Event("load"));
    await settle();
    expect(listRequested()).toEqual(FILES);
  });

  it("requests nothing while a read is running", async () => {
    const queryClient = new QueryClient();
    let answer = (_rows: string): void => undefined;
    const read = queryClient.fetchQuery({
      queryKey: ["inbox"],
      queryFn: () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    });
    renderDownloads(queryClient);
    await settle();
    expect(fetchFile).not.toHaveBeenCalled();

    answer("rows");
    await read;
    await settle();
    expect(listRequested()).toEqual(FILES);
  });

  it("requests nothing once the page was left before it loaded", async () => {
    readyState = "interactive";
    const { unmount } = renderDownloads();
    unmount();
    window.dispatchEvent(new Event("load"));
    await settle();

    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("keeps the first render's files when a later one names none", async () => {
    readyState = "interactive";
    const { rerender } = renderDownloads();
    rerender({ files: [] });
    window.dispatchEvent(new Event("load"));
    await settle();

    expect(listRequested()).toEqual(FILES);
  });

  it("still requests the other files when one download fails", async () => {
    fetchFile.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderDownloads();
    await settle();

    expect(listRequested()).toEqual(FILES);
  });
});
