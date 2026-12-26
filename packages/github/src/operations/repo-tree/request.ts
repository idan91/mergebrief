import type { Octokit } from "octokit";
import { HttpStatuses } from "types/http";

async function readBody(body: ReadableStream<Uint8Array>, maxBytes: number) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      return undefined;
    }
    text += decoder.decode(chunk, { stream: true });
  }
  const complete = text + decoder.decode();
  return complete;
}

/** Octokit buffers error bodies even with success parsing off. Discard them at fetch. */
export function createBoundedFetch(
  octokit: Octokit,
  maxBytes: number,
): typeof fetch {
  const send: typeof fetch =
    octokit.request.endpoint.DEFAULTS.request?.fetch ?? globalThis.fetch;
  return async (input, init) => {
    init?.signal?.throwIfAborted();
    const response = await send(input, init);
    const { status, body } = response;
    const headers = new Headers({ "content-type": "application/json" });
    if (status !== HttpStatuses.OK || body === null) {
      await body?.cancel();
      for (const name of [
        "x-ratelimit-remaining",
        "x-ratelimit-reset",
        "retry-after",
      ]) {
        const value = response.headers.get(name);
        if (value !== null) {
          headers.set(name, value);
        }
      }
      return new Response(null, { status, headers });
    }

    const text = await readBody(body, maxBytes);
    return new Response(text, { headers });
  };
}
