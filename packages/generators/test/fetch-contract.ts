import type { ConfigError } from "../src/contract/errors";
import type { Generation } from "../src/contract/generation";
import type { Generator } from "../src/contract/generator";
import type { Result } from "types/utils";
import type {
  ContractGeneratorHandle,
  ContractTurn,
  GeneratorContractHarness,
} from "./contract";
import { getRequestBody, getRequestUrl } from "./helpers";

interface SseBodyOptions {
  /** The model each chunk says served it; omitted from the chunks when absent. */
  servedModel?: string | undefined;
  refusal?: string;
}

export function sseBody(
  content: string,
  { servedModel, refusal }: SseBodyOptions = {},
): string {
  const events: string[] = [];
  const push = (delta: unknown, finishReason: string | null) => {
    const choices = [{ index: 0, delta, finish_reason: finishReason }];
    events.push(`data: ${JSON.stringify({ model: servedModel, choices })}\n\n`);
  };
  // Split the content across two deltas, accumulation must reassemble.
  const cut = Math.ceil(content.length / 2);
  for (const piece of [content.slice(0, cut), content.slice(cut)]) {
    push({ content: piece }, null);
  }
  if (refusal !== undefined) {
    push({ refusal }, null);
  }
  push({}, "stop");
  events.push("data: [DONE]\n\n");
  return events.join("");
}

interface RecordedMessage {
  role: string;
  content: string;
}

function isRecordedMessage(value: unknown): value is RecordedMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "role") === "string" &&
    typeof Reflect.get(value, "content") === "string"
  );
}

/** Never responds; aborts the caller's signal and rejects like fetch does. */
function abortLikeFetch(
  controller: AbortController,
  init: RequestInit | undefined,
): Promise<Response> {
  queueMicrotask(() => controller.abort());
  return new Promise<Response>((_resolve, reject) => {
    const fail = () =>
      reject(new DOMException("The operation was aborted.", "AbortError"));
    if (init?.signal?.aborted) {
      fail();
    } else {
      init?.signal?.addEventListener("abort", fail);
    }
  });
}

interface FetchContractOptions {
  expectedOrigin: Generation;
  servedModel?: string | undefined;
  isAbortRejection(error: unknown): boolean;
  /** Answers the adapter's boot listing; null for any other request. */
  answerPreflight(url: string): Response | null;
  createCore(
    fixtureFetch: typeof fetch,
    failureDir: string,
  ): Promise<Result<Generator, ConfigError>>;
}

/**
 * Runs the shared conformance suite against fetch-level fixtures: a real
 * `openai` SDK client whose injected fetch serves scripted SSE bodies.
 */
export function makeFetchContractHarness({
  expectedOrigin,
  servedModel,
  isAbortRejection,
  answerPreflight,
  createCore,
}: FetchContractOptions): GeneratorContractHarness {
  return {
    expectedOrigin,
    // Structured outputs surface refusals on a dedicated delta channel.
    supportsRefusal: true,
    isAbortRejection,
    async make(turns: readonly ContractTurn[], failureDir: string) {
      const recorded: RecordedMessage[][] = [];
      const controller = new AbortController();

      const fixtureFetch: typeof fetch = async (input, init) => {
        const preflight = answerPreflight(getRequestUrl(input));
        if (preflight) {
          return preflight;
        }
        const body: unknown = JSON.parse(getRequestBody(init));
        const messages =
          typeof body === "object" && body !== null
            ? Reflect.get(body, "messages")
            : [];
        const turn = turns[recorded.length] ?? turns[turns.length - 1];
        recorded.push(
          Array.isArray(messages) ? messages.filter(isRecordedMessage) : [],
        );
        if (turn === undefined) {
          throw new Error("no scripted turn left");
        }
        if ("abort" in turn) {
          return abortLikeFetch(controller, init);
        }
        const sse =
          "refusal" in turn
            ? sseBody("", { servedModel, refusal: "I can't help with that." })
            : sseBody(turn.raw, { servedModel });
        return new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      };

      const core = await createCore(fixtureFetch, failureDir);
      if (!core.ok) {
        throw new Error(core.error.issues.join("; "));
      }

      const handle: ContractGeneratorHandle = {
        generator: core.value,
        attempts: () => recorded.length,
        feedbackSeen: () => {
          const retry = recorded[1];
          if (!retry) {
            return null;
          }
          // Everything past the base [system, user] pair is feedback.
          return retry
            .slice(2)
            .map((message) => message.content)
            .join("\n");
        },
      };
      if (turns.some((turn) => "abort" in turn)) {
        handle.signal = controller.signal;
      }
      return handle;
    },
  };
}
