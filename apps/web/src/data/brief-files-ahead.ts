// oxlint-disable-next-line import/default -- vite answers `?worker&url` with a module whose default export is the built worker's address; the lint reads the worker's own exports
import tokenWorkerFile from "@web/utils/diffTokens/worker?worker&url";

/**
 * The Brief page's files to download ahead, from the route's own. The syntax
 * worker starts outside the route's files, so the server's list never names
 * it. An empty list stays empty: the server sent none because the reader
 * saves data or the Inbox shows no row to click.
 */
export function listBriefFilesAhead(routeFiles: readonly string[]): string[] {
  if (routeFiles.length === 0) {
    return [];
  }
  return [...routeFiles, tokenWorkerFile];
}
