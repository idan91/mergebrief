import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

function waitForPageLoad(): Promise<void> {
  if (document.readyState === "complete") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    window.addEventListener("load", () => resolve(), { once: true });
  });
}

function waitForReads(queryClient: QueryClient): Promise<void> {
  if (queryClient.isFetching() === 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const unsubscribe = queryClient.getQueryCache().subscribe(() => {
      if (queryClient.isFetching() === 0) {
        unsubscribe();
        resolve();
      }
    });
  });
}

/** The body is read to its end, or the browser keeps no copy. */
async function downloadFile(file: string): Promise<void> {
  const response = await fetch(file, { priority: "low" });
  await response.arrayBuffer();
}

/**
 * Downloads the files the first render names into the browser's cache, once
 * the page has loaded and no read is running. A plain `fetch`, never an
 * `import()` or a module preload: Chromium remembers a failed module for the
 * life of the page, so one dropped download would break the click it is for.
 */
export function useIdleFileDownloads(files: readonly string[]): void {
  // A later client-side load of the same route names none.
  const [firstFiles] = useState(files);
  const queryClient = useQueryClient();

  useEffect(() => {
    let left = false;

    async function downloadWhenIdle(): Promise<void> {
      await waitForPageLoad();
      await waitForReads(queryClient);
      if (left) {
        return;
      }
      // A failed download costs nothing: the click asks for the file again.
      await Promise.allSettled(firstFiles.map(downloadFile));
    }
    void downloadWhenIdle();

    return () => {
      left = true;
    };
  }, [firstFiles, queryClient]);
}
