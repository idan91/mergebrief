import { afterEach, describe, expect, it, vi } from "vitest";

import { workerReplySchema } from "./schemas";
import { DiffLineKinds } from "types/diff-lines";
import {
  GrammarNames,
  TokenizeModes,
  TokenMessageKinds,
  type GrammarName,
  type TokenizableRow,
  type TokensReply,
} from "./types";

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

function sendTokenize(requestId: number): void {
  sendToWorker({
    kind: TokenMessageKinds.TOKENIZE,
    requestId,
    sourceId: `chunk-${String(requestId)}`,
    grammar: GrammarNames.TYPESCRIPT,
    mode: TokenizeModes.HUNK,
    rows: TSX_ROWS,
  });
}

/** Queues messages behind the running task, as the page's own posts are. */
function queueToWorker(messages: readonly unknown[]): void {
  const { port1, port2 } = new MessageChannel();
  port1.addEventListener("message", () => {
    port1.close();
    messages.forEach((message) => {
      sendToWorker(message);
    });
  });
  port1.start();
  port2.postMessage(undefined);
}

async function readOneReply(): Promise<unknown> {
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });

  return sent[0];
}

function listRepliedIds(): number[] {
  return sent.map((message) => workerReplySchema.parse(message).requestId);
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock("shiki/langs/typescript.mjs");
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

  it("never colours queued chunks cancelled while the one before them ran", async () => {
    await startWorkerModule();
    const cancels = [2, 3].map((requestId) => ({
      kind: TokenMessageKinds.CANCEL,
      requestId,
    }));
    // The worker reads the clock as it starts a chunk.
    vi.spyOn(performance, "now").mockImplementationOnce(() => {
      queueToWorker(cancels);
      return 0;
    });

    [1, 2, 3, 4].forEach((requestId) => {
      sendTokenize(requestId);
    });
    await vi.waitFor(() => {
      expect(listRepliedIds()).toContain(4);
    });

    expect(listRepliedIds()).toEqual([1, 4]);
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

  it("loads a grammar on a warm request and then serves a chunk", async () => {
    const loadTypeScript = vi.fn();
    vi.doMock(import("shiki/langs/typescript.mjs"), (importOriginal) => {
      loadTypeScript();
      return importOriginal();
    });
    await startWorkerModule();
    sendToWorker({
      kind: TokenMessageKinds.WARM,
      grammars: [GrammarNames.TYPESCRIPT],
    });
    await vi.waitFor(
      () => {
        expect(loadTypeScript).toHaveBeenCalledOnce();
      },
      { timeout: COLD_GRAMMAR_WAIT_MS },
    );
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

describe("diff token worker's first line in a language", () => {
  const SLOW_START_MS = 1000;
  const ROWS: TokenizableRow[] = [
    { kind: DiffLineKinds.ADD, content: 'const total = count("a") + 1;' },
    { kind: DiffLineKinds.ADD, content: "return total;" },
  ];

  /** Time passes once, while the first line to be coloured is under way. */
  function stubSlowStart(): void {
    vi.spyOn(Date, "now").mockReturnValue(SLOW_START_MS).mockReturnValueOnce(0);
  }

  /** Every look at the clock is past shiki's limit for one line. */
  function stubSlowClock(): void {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => {
      now += SLOW_START_MS;
      return now;
    });
  }

  function sendRows(requestId: number): void {
    sendToWorker({
      kind: TokenMessageKinds.TOKENIZE,
      requestId,
      sourceId: "chunk-1",
      grammar: GrammarNames.TSX,
      mode: TokenizeModes.STANDALONE,
      rows: ROWS,
    });
  }

  async function readReplyCount(count: number): Promise<void> {
    await vi.waitFor(
      () => {
        expect(sent).toHaveLength(count);
      },
      { timeout: COLD_GRAMMAR_WAIT_MS },
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("colours it as it would once the language is warm", async () => {
    await startWorkerModule();
    stubSlowStart();
    sendRows(1);
    await readReplyCount(1);
    vi.restoreAllMocks();
    sendRows(2);
    await readReplyCount(2);

    expect(readTokensByRow(1)).toEqual(readTokensByRow(2));
  });

  it("still gives up on real code that is slow by itself", async () => {
    await startWorkerModule();
    stubSlowClock();
    sendRows(1);
    await readReplyCount(1);
    vi.restoreAllMocks();
    sendRows(2);
    await readReplyCount(2);

    expect(readTokensByRow(1)).not.toEqual(readTokensByRow(2));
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
