import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { AnthropicGenerator } from "../src/adapters/anthropic";

/**
 * onResponseStart through the real SDK over a fake wire: it says when a
 * provider starts to answer, which is before the answer ends.
 */

const Schema = z.object({ ok: z.boolean() });

type StreamEvent = { readonly type: string } & Record<string, unknown>;

const START: StreamEvent = {
  type: "message_start",
  message: {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-4-8",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  },
};
const ANSWER: readonly StreamEvent[] = [
  {
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "" },
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: '{"ok":true}' },
  },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 5 },
  },
  { type: "message_stop" },
];

/** A provider that answers 200 at once and sends events only when told. */
function makeWire() {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(opened) {
      controller = opened;
    },
  });
  const fetch = vi.fn(
    async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
  );
  return {
    fetch,
    send(events: readonly StreamEvent[]) {
      for (const event of events) {
        controller?.enqueue(
          encoder.encode(
            `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
          ),
        );
      }
    },
    end() {
      controller?.close();
    },
  };
}

describe("the start of a provider's answer", () => {
  it("is told on the first event, before the answer ends", async () => {
    const wire = makeWire();
    const onResponseStart = vi.fn();
    const onSettled = vi.fn();
    const generator = new AnthropicGenerator(
      new Anthropic({ apiKey: "test", fetch: wire.fetch }),
    );
    const generation = generator
      .generate({
        schema: Schema,
        system: "s",
        user: "u",
        effort: "medium",
        label: "response-start",
        onResponseStart,
      })
      .finally(onSettled);
    await vi.waitFor(() => expect(wire.fetch).toHaveBeenCalledOnce());
    expect(onResponseStart).not.toHaveBeenCalled();

    wire.send([START]);
    await vi.waitFor(() => expect(onResponseStart).toHaveBeenCalledOnce());
    expect(onSettled).not.toHaveBeenCalled();

    wire.send(ANSWER);
    wire.end();
    expect(await generation).toEqual({ ok: true });
    expect(onResponseStart).toHaveBeenCalledOnce();
  });
});
