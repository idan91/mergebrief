import { afterEach, describe, expect, it, vi } from "vitest";

import type * as JavaScriptEngineModule from "shiki/engine/javascript";

import primeSample from "./prime-sample.txt?raw";
import { workerReplySchema } from "./schemas";
import type * as TokenizeChunkModule from "./tokenizeChunk";
import { DiffLineKinds } from "types/diff-lines";
import {
  GrammarNames,
  TokenizeModes,
  TokenMessageKinds,
  type GrammarName,
  type TokenizableRow,
  type TokensReply,
} from "./types";

const PRIME_LINE_COUNT = primeSample.trim().split("\n").length;

interface WorkerScope {
  listeners: Map<string, (event: unknown) => void>;
  addEventListener: (type: string, handler: (event: unknown) => void) => void;
  postMessage: (message: unknown) => void;
}

const TSX_ROWS: TokenizableRow[] = [
  { kind: DiffLineKinds.HUNK, content: "@@ -1,2 +1,2 @@" },
  { kind: DiffLineKinds.ADD, content: "const a = 1;" },
  { kind: DiffLineKinds.CTX, content: "const b = 2;" },
];

// A cold grammar import outlasts vi.waitFor's 1 s default: C++ pulls in five
// modules. Kept under vite.config.ts's 20 s testTimeout so a hang fails here.
const COLD_GRAMMAR_WAIT_MS = 10_000;

const GRAMMAR_SAMPLES: [GrammarName, string][] = [
  [GrammarNames.C, 'int main(void) { return printf("hi"); }'],
  [GrammarNames.CPP, "template <typename T> class Box { T value; };"],
  [GrammarNames.CSHARP, 'public class A { string b = "hi"; }'],
  [GrammarNames.GO, 'func main() { fmt.Println("hi") }'],
  [GrammarNames.JAVA, 'public class A { String b = "hi"; }'],
  [GrammarNames.KOTLIN, 'fun main() { val a = "hi" }'],
  [GrammarNames.PHP, 'function a($b) { return "hi" . $b; }'],
  [GrammarNames.RUST, "fn main() { let a: u32 = 42; }"],
  [GrammarNames.SWIFT, 'func a(b: Int) -> String { return "hi" }'],
  [GrammarNames.DART, 'void main() { final a = "hi"; }'],
  [GrammarNames.ELIXIR, 'def greet(name), do: "hi #{name}"'],
  [GrammarNames.HCL, 'variable "region" { default = "eu" }'],
  [GrammarNames.LUA, 'local function greet() return "hi" end'],
  [GrammarNames.POWERSHELL, 'function Get-Name { return "hi" }'],
  [GrammarNames.R, 'greet <- function(name) { paste("hi", name) }'],
  [GrammarNames.SCALA, 'object Main { val a: String = "hi" }'],
  [GrammarNames.SVELTE, '<script>let count = 0;</script><p class="a">hi</p>'],
  [GrammarNames.TERRAFORM, 'resource "aws_s3_bucket" "a" { bucket = "b" }'],
];

let sent: unknown[] = [];
let scope: WorkerScope | undefined;

async function startWorkerModule(): Promise<void> {
  sent = [];
  const listeners = new Map<string, (event: unknown) => void>();
  scope = {
    listeners,
    addEventListener: (type, handler) => {
      listeners.set(type, handler);
    },
    postMessage: (message: unknown) => {
      sent.push(message);
    },
  };
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("./worker");
}

function sendToWorker(message: unknown): void {
  scope?.listeners.get("message")?.({ data: message });
}

async function readOneReply(): Promise<unknown> {
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  return sent[0];
}

type TokensByRow = TokensReply["tokensByRow"];

function readTokensByRow(requestId: number): TokensByRow {
  const replies = sent.map((message) => workerReplySchema.parse(message));
  const reply = replies.find((candidate) => candidate.requestId === requestId);
  if (reply?.kind !== TokenMessageKinds.TOKENS) {
    throw new Error(`no tokens reply for request ${String(requestId)}`);
  }

  return reply.tokensByRow;
}

function readRowTokens(tokensByRow: TokensByRow, row: number): unknown {
  return tokensByRow.find(([index]) => index === row)?.[1];
}

/** Long enough for a priming that did not stop to run several more lines. */
async function settleWorker(): Promise<void> {
  for (let turn = 0; turn < PRIME_LINE_COUNT; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function sendTypeScriptChunk(requestId: number): void {
  sendToWorker({
    kind: TokenMessageKinds.TOKENIZE,
    requestId,
    sourceId: `chunk-${String(requestId)}`,
    grammar: GrammarNames.TYPESCRIPT,
    mode: TokenizeModes.HUNK,
    rows: TSX_ROWS,
  });
}

function sendPrime(grammar: GrammarName): void {
  sendToWorker({ kind: TokenMessageKinds.PRIME, grammars: [grammar] });
}

/** Runs `onLine` after each line the worker primes. */
function watchPrimedLines(onLine: (count: number) => void): void {
  let count = 0;
  vi.doMock("./tokenizeChunk", async (importOriginal) => {
    const actual = await importOriginal<typeof TokenizeChunkModule>();
    const tokenizeSide: typeof actual.tokenizeSide = (...input) => {
      const lines = actual.tokenizeSide(...input);
      count += 1;
      onLine(count);
      return lines;
    };
    return { ...actual, tokenizeSide };
  });
}

/** Counts the regex patterns the engine is handed, which it compiles then. */
function countCompiledPatterns(): () => number {
  let count = 0;
  vi.doMock("shiki/engine/javascript", async (importOriginal) => {
    const actual = await importOriginal<typeof JavaScriptEngineModule>();
    return {
      ...actual,
      createJavaScriptRegexEngine: () => {
        const engine = actual.createJavaScriptRegexEngine();
        return {
          ...engine,
          createScanner: (patterns: (string | RegExp)[]) => {
            count += patterns.length;
            return engine.createScanner(patterns);
          },
        };
      },
    };
  });

  return () => count;
}

afterEach(() => {
  vi.doUnmock("./tokenizeChunk");
  vi.doUnmock("shiki/engine/javascript");
  vi.unstubAllGlobals();
  scope = undefined;
});

describe("diff token worker", () => {
  it("replies with tokens keyed by diff row", async () => {
    await startWorkerModule();
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 7,
      sourceId: "chunk-1",
      grammar: GrammarNames.TSX,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });

    const reply = workerReplySchema.parse(await readOneReply());

    expect(reply.kind).toBe(TokenMessageKinds.TOKENS);
    expect(reply.requestId).toBe(7);
    if (reply.kind !== TokenMessageKinds.TOKENS) {
      return;
    }
    expect(
      reply.tokensByRow.map(([row]) => row).toSorted((a, b) => a - b),
    ).toEqual([1, 2]);
  });

  it("stays silent on a message it cannot read", async () => {
    await startWorkerModule();
    sendToWorker({ kind: "shade" });
    await Promise.resolve();

    expect(sent).toEqual([]);
  });

  it("fails a request it cannot read that still names its id", async () => {
    await startWorkerModule();
    sendToWorker({ kind: "tokenize", requestId: 7, sourceId: "c7" });
    await Promise.resolve();

    expect(sent).toEqual([
      { kind: "failed", requestId: 7, sourceId: "c7", reason: "tokenize" },
    ]);
  });

  it("stays silent on an unreadable warm that names an id", async () => {
    await startWorkerModule();
    sendToWorker({ kind: "warm", requestId: 8, sourceId: "c8" });
    await Promise.resolve();

    expect(sent).toEqual([]);
  });

  it("still serves a later request for a chunk it cancelled", async () => {
    await startWorkerModule();
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 4,
      sourceId: "chunk-1",
      grammar: GrammarNames.TYPESCRIPT,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });
    sendToWorker({ kind: TokenMessageKinds.CANCEL, requestId: 4 });
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 5,
      sourceId: "chunk-1",
      grammar: GrammarNames.TYPESCRIPT,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });

    const reply = workerReplySchema.parse(await readOneReply());

    expect(reply.requestId).toBe(5);
  });

  it("serves the next request after a cancel that came too late", async () => {
    await startWorkerModule();
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 1,
      sourceId: "chunk-1",
      grammar: GrammarNames.TYPESCRIPT,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });
    await readOneReply();
    sendToWorker({ kind: TokenMessageKinds.CANCEL, requestId: 1 });
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 2,
      sourceId: "chunk-2",
      grammar: GrammarNames.TYPESCRIPT,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });

    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
  });

  it("serves a chunk on a grammar a warm request already loaded", async () => {
    await startWorkerModule();
    sendToWorker({
      kind: TokenMessageKinds.WARM,
      grammars: [GrammarNames.TYPESCRIPT],
    });
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId: 1,
      sourceId: "chunk-1",
      grammar: GrammarNames.TYPESCRIPT,
      mode: TokenizeModes.HUNK,
      rows: TSX_ROWS,
    });

    const reply = workerReplySchema.parse(await readOneReply());

    expect(reply.kind).toBe(TokenMessageKinds.TOKENS);
  });

  it("tokenizes a standalone snippet in row order", async () => {
    await startWorkerModule();
    const rows: TokenizableRow[] = [
      { kind: DiffLineKinds.DEL, content: "const label = `" },
      { kind: DiffLineKinds.ADD, content: "total + 1;" },
    ];
    const request = {
      kind: TokenMessageKinds.TOKENIZE,
      sourceId: "snippet-1",
      grammar: GrammarNames.TSX,
      rows,
    };
    sendToWorker({ ...request, requestId: 11, mode: TokenizeModes.STANDALONE });
    sendToWorker({ ...request, requestId: 12, mode: TokenizeModes.HUNK });

    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    const standalone = readTokensByRow(11);

    expect(standalone.map(([row]) => row).toSorted((a, b) => a - b)).toEqual([
      0, 1,
    ]);
    expect(readRowTokens(standalone, 1)).not.toEqual(
      readRowTokens(readTokensByRow(12), 1),
    );
  });
});

describe("priming a grammar", () => {
  it("leaves the first chunk under a tenth of its patterns to compile", async () => {
    const readCount = countCompiledPatterns();
    await startWorkerModule();
    sendTypeScriptChunk(1);
    await readOneReply();
    const coldCount = readCount();

    let primedLines = 0;
    watchPrimedLines((count) => {
      primedLines = count;
    });
    await startWorkerModule();
    sendPrime(GrammarNames.TYPESCRIPT);
    await vi.waitFor(
      () => {
        expect(primedLines).toBe(PRIME_LINE_COUNT);
      },
      { timeout: COLD_GRAMMAR_WAIT_MS },
    );
    const primedCount = readCount();
    sendTypeScriptChunk(1);
    await readOneReply();

    expect(coldCount).toBeGreaterThan(0);
    expect(readCount() - primedCount).toBeLessThan(coldCount / 10);
  });

  it("primes no further line once a chunk is asked for", async () => {
    let primedLines = 0;
    watchPrimedLines((count) => {
      primedLines = count;
      if (count === 3) {
        sendTypeScriptChunk(1);
      }
    });
    await startWorkerModule();
    sendPrime(GrammarNames.TYPESCRIPT);
    await readOneReply();
    await settleWorker();

    expect(primedLines).toBe(3);
  });

  it("answers nothing of its own", async () => {
    let primedLines = 0;
    watchPrimedLines((count) => {
      primedLines = count;
    });
    await startWorkerModule();
    sendPrime(GrammarNames.JSON);
    await vi.waitFor(
      () => {
        expect(primedLines).toBe(PRIME_LINE_COUNT);
      },
      { timeout: COLD_GRAMMAR_WAIT_MS },
    );

    expect(sent).toHaveLength(0);
  });
});

describe("diff token worker grammar loaders", () => {
  it.each(GRAMMAR_SAMPLES)(
    "colours a %s row through its grammar loader",
    async (grammar, content) => {
      await startWorkerModule();
      sendToWorker({
        kind: TokenMessageKinds.TOKENIZE,
        requestId: 1,
        sourceId: "chunk-1",
        grammar,
        mode: TokenizeModes.HUNK,
        rows: [
          { kind: DiffLineKinds.HUNK, content: "@@ -0,0 +1 @@" },
          { kind: DiffLineKinds.ADD, content, newLine: 1 },
        ],
      });

      await vi.waitFor(
        () => {
          expect(sent).toHaveLength(1);
        },
        { timeout: COLD_GRAMMAR_WAIT_MS },
      );
      const row = readTokensByRow(1).find(([index]) => index === 1)?.[1] ?? [];
      const classIds = new Set(row.map((token) => token.classId));

      expect(classIds.size).toBeGreaterThan(1);
    },
  );
});
