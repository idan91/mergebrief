import type { ViewerDownload } from "../types";

/**
 * The download one request makes from GitHub. It ends at its deadline, or
 * with its request, unless another request waits on the resize made from it:
 * then it ends once the last of those has gone too.
 */
export function createViewerDownload(
  client: AbortSignal,
  deadline: AbortSignal,
): ViewerDownload {
  const unneeded = new AbortController();
  let waiting = 0;
  function endWhenUnneeded(): void {
    if (client.aborted && waiting === 0) {
      unneeded.abort(client.reason);
    }
  }
  client.addEventListener("abort", endWhenUnneeded, { once: true });
  endWhenUnneeded();

  return {
    signal: AbortSignal.any([unneeded.signal, deadline]),
    hold() {
      waiting += 1;
      return () => {
        waiting -= 1;
        endWhenUnneeded();
      };
    },
  };
}
