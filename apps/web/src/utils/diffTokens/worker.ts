/// <reference lib="webworker" />
import {
  createHighlighterCore,
  type HighlighterCore,
  type LanguageRegistration,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

import { unreadableRequestSchema, workerRequestSchema } from "./schemas";
import { MERGEBRIEF_DARK, MERGEBRIEF_THEME_NAME } from "./theme";
import { tokenizeRows } from "./tokenizeChunk";
import {
  GrammarNames,
  TokenFailureReasons,
  TokenMessageKinds,
  type GrammarName,
  type TokenFailureReason,
  type TokenizeRequest,
  type WarmRequest,
  type WorkerReply,
} from "./types";

declare const self: DedicatedWorkerGlobalScope;

interface GrammarModule {
  default: LanguageRegistration[];
}

type GrammarLoader = () => Promise<GrammarModule>;

/**
 * One dynamic import per grammar, so the bundler emits one chunk per language
 * and a TypeScript pull request downloads TypeScript alone.
 */
const GRAMMAR_LOADERS: Record<GrammarName, GrammarLoader> = {
  [GrammarNames.ASTRO]: () => import("shiki/langs/astro.mjs"),
  [GrammarNames.C]: () => import("shiki/langs/c.mjs"),
  [GrammarNames.CPP]: () => import("shiki/langs/cpp.mjs"),
  [GrammarNames.CSHARP]: () => import("shiki/langs/csharp.mjs"),
  [GrammarNames.CSS]: () => import("shiki/langs/css.mjs"),
  [GrammarNames.DART]: () => import("shiki/langs/dart.mjs"),
  [GrammarNames.DIFF]: () => import("shiki/langs/diff.mjs"),
  [GrammarNames.DOCKER]: () => import("shiki/langs/docker.mjs"),
  [GrammarNames.DOTENV]: () => import("shiki/langs/dotenv.mjs"),
  [GrammarNames.ELIXIR]: () => import("shiki/langs/elixir.mjs"),
  [GrammarNames.GO]: () => import("shiki/langs/go.mjs"),
  [GrammarNames.GRAPHQL]: () => import("shiki/langs/graphql.mjs"),
  [GrammarNames.HCL]: () => import("shiki/langs/hcl.mjs"),
  [GrammarNames.HTML]: () => import("shiki/langs/html.mjs"),
  [GrammarNames.INI]: () => import("shiki/langs/ini.mjs"),
  [GrammarNames.JAVA]: () => import("shiki/langs/java.mjs"),
  [GrammarNames.JAVASCRIPT]: () => import("shiki/langs/javascript.mjs"),
  [GrammarNames.JSON]: () => import("shiki/langs/json.mjs"),
  [GrammarNames.JSONC]: () => import("shiki/langs/jsonc.mjs"),
  [GrammarNames.JSX]: () => import("shiki/langs/jsx.mjs"),
  [GrammarNames.KOTLIN]: () => import("shiki/langs/kotlin.mjs"),
  [GrammarNames.LUA]: () => import("shiki/langs/lua.mjs"),
  [GrammarNames.MAKE]: () => import("shiki/langs/make.mjs"),
  [GrammarNames.MARKDOWN]: () => import("shiki/langs/markdown.mjs"),
  [GrammarNames.MDX]: () => import("shiki/langs/mdx.mjs"),
  [GrammarNames.PHP]: () => import("shiki/langs/php.mjs"),
  [GrammarNames.POWERSHELL]: () => import("shiki/langs/powershell.mjs"),
  [GrammarNames.PYTHON]: () => import("shiki/langs/python.mjs"),
  [GrammarNames.R]: () => import("shiki/langs/r.mjs"),
  [GrammarNames.RUST]: () => import("shiki/langs/rust.mjs"),
  [GrammarNames.SCALA]: () => import("shiki/langs/scala.mjs"),
  [GrammarNames.SCSS]: () => import("shiki/langs/scss.mjs"),
  [GrammarNames.SHELLSCRIPT]: () => import("shiki/langs/shellscript.mjs"),
  [GrammarNames.SQL]: () => import("shiki/langs/sql.mjs"),
  [GrammarNames.SVELTE]: () => import("shiki/langs/svelte.mjs"),
  [GrammarNames.SWIFT]: () => import("shiki/langs/swift.mjs"),
  [GrammarNames.TERRAFORM]: () => import("shiki/langs/terraform.mjs"),
  [GrammarNames.TOML]: () => import("shiki/langs/toml.mjs"),
  [GrammarNames.TSX]: () => import("shiki/langs/tsx.mjs"),
  [GrammarNames.TYPESCRIPT]: () => import("shiki/langs/typescript.mjs"),
  [GrammarNames.VUE]: () => import("shiki/langs/vue.mjs"),
  [GrammarNames.XML]: () => import("shiki/langs/xml.mjs"),
  [GrammarNames.YAML]: () => import("shiki/langs/yaml.mjs"),
};

let highlighterPromise: Promise<HighlighterCore> | undefined;
const grammarLoads = new Map<GrammarName, Promise<void>>();
const startedGrammars = new Set<GrammarName>();
const cancelledRequests = new Set<number>();
const inFlightRequests = new Set<number>();

self.addEventListener("message", (event: MessageEvent<unknown>) => {
  void receiveMessage(event.data);
});

async function receiveMessage(data: unknown): Promise<void> {
  const parsed = workerRequestSchema.safeParse(data);
  if (!parsed.success) {
    replyToUnreadable(data);
    return;
  }

  if (parsed.data.kind === TokenMessageKinds.WARM) {
    await warmGrammars(parsed.data);
    return;
  }

  if (parsed.data.kind === TokenMessageKinds.CANCEL) {
    cancelledRequests.add(parsed.data.requestId);
    return;
  }

  const reply = await shapeTokenizeReply(parsed.data);
  if (reply === undefined) {
    return;
  }

  // A worker scope's postMessage takes no target origin; the rule reads window's.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  self.postMessage(reply);
}

/** `undefined` where the reader has already scrolled past this chunk. */
async function shapeTokenizeReply(
  request: TokenizeRequest,
): Promise<WorkerReply | undefined> {
  inFlightRequests.add(request.requestId);

  try {
    return await runTokenize(request);
  } finally {
    inFlightRequests.delete(request.requestId);
    pruneCancelledBelow(readPruneFloor(request.requestId));
  }
}

async function runTokenize(
  request: TokenizeRequest,
): Promise<WorkerReply | undefined> {
  const highlighter = await loadHighlighterForGrammar(request.grammar);
  if (highlighter === undefined) {
    return shapeFailure(request, TokenFailureReasons.GRAMMAR_LOAD);
  }

  return runInTurn(() => tokenizeRequest(highlighter, request));
}

function tokenizeRequest(
  highlighter: HighlighterCore,
  request: TokenizeRequest,
): WorkerReply | undefined {
  if (readCancelled(request.requestId)) {
    return undefined;
  }

  try {
    const startedAt = performance.now();
    startGrammar(highlighter, request.grammar);
    const byRow = tokenizeRows(
      highlighter,
      request.rows,
      request.grammar,
      request.mode,
    );
    const tokenizeMs = performance.now() - startedAt;

    return {
      kind: TokenMessageKinds.TOKENS,
      requestId: request.requestId,
      sourceId: request.sourceId,
      tokensByRow: [...byRow.entries()],
      tokenizeMs,
    };
  } catch {
    return shapeFailure(request, TokenFailureReasons.TOKENIZE);
  }
}

/**
 * shiki gives up on a line after 500 ms and leaves the rest miscoloured, and a
 * grammar's first line also pays to compile its patterns. A line nobody reads
 * pays that instead, with no limit, so the limit only measures real code.
 */
function startGrammar(
  highlighter: HighlighterCore,
  grammar: GrammarName,
): void {
  if (startedGrammars.has(grammar)) {
    return;
  }

  highlighter.codeToTokensBase("x", {
    lang: grammar,
    theme: MERGEBRIEF_THEME_NAME,
    tokenizeTimeLimit: 0,
  });
  startedGrammars.add(grammar);
}

function shapeFailure(
  request: TokenizeRequest,
  reason: TokenFailureReason,
): WorkerReply {
  return {
    kind: TokenMessageKinds.FAILED,
    requestId: request.requestId,
    sourceId: request.sourceId,
    reason,
  };
}

async function warmGrammars(request: WarmRequest): Promise<void> {
  const highlighter = await loadHighlighter().catch(() => undefined);
  if (highlighter === undefined) {
    return;
  }

  await Promise.allSettled(
    request.grammars.map((grammar) => loadGrammar(highlighter, grammar)),
  );
}

async function loadHighlighterForGrammar(
  grammar: GrammarName,
): Promise<HighlighterCore | undefined> {
  try {
    const highlighter = await loadHighlighter();
    await loadGrammar(highlighter, grammar);

    return highlighter;
  } catch {
    return undefined;
  }
}

function readCancelled(requestId: number): boolean {
  return cancelledRequests.delete(requestId);
}

// Request ids are monotonic on the client, so a cancel below every id still
// running can never be claimed. Without this the set keeps every cancel that
// landed after its own reply had already gone out.
function pruneCancelledBelow(floor: number): void {
  for (const cancelled of cancelledRequests) {
    if (cancelled < floor) {
      cancelledRequests.delete(cancelled);
    }
  }
}

function readPruneFloor(requestId: number): number {
  let lowest: number | undefined;

  for (const inFlight of inFlightRequests) {
    if (lowest === undefined || inFlight < lowest) {
      lowest = inFlight;
    }
  }

  return lowest ?? requestId + 1;
}

let lastJob: Promise<unknown> = Promise.resolve();

// Tokenizing is synchronous, so each job starts in a task of its own, queued
// once the one before it is done: cancels that arrived meanwhile are read first.
function runInTurn<Outcome>(job: () => Outcome): Promise<Outcome> {
  const turn = lastJob.then(drainMessageQueue).then(job);
  lastJob = turn;

  return turn;
}

// A port, not a timer: browsers hold chained timers back 4 ms each.
function drainMessageQueue(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener("message", () => {
      port1.close();
      resolve();
    });
    port1.start();
    port2.postMessage(undefined);
  });
}

function loadHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    themes: [MERGEBRIEF_DARK],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  }).catch((reason: unknown) => {
    highlighterPromise = undefined;
    throw reason;
  });

  return highlighterPromise;
}

// A request this build cannot read still names a request id when the client
// is newer than the cached worker; answering keeps that chunk from pending
// forever.
function replyToUnreadable(data: unknown): void {
  const parsed = unreadableRequestSchema.safeParse(data);
  if (!parsed.success) {
    return;
  }

  const reply: WorkerReply = {
    kind: TokenMessageKinds.FAILED,
    requestId: parsed.data.requestId,
    sourceId: parsed.data.sourceId,
    reason: TokenFailureReasons.TOKENIZE,
  };
  // A worker scope's postMessage takes no target origin; the rule reads window's.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  self.postMessage(reply);
}

// A settled load is a no-op on every later request; a rejected one is
// forgotten so a transient chunk fetch failure can be retried.
function loadGrammar(
  highlighter: HighlighterCore,
  grammar: GrammarName,
): Promise<void> {
  const inFlight = grammarLoads.get(grammar);
  if (inFlight !== undefined) {
    return inFlight;
  }

  const started = GRAMMAR_LOADERS[grammar]()
    .then(async (module) => {
      await highlighter.loadLanguage(module.default);

      return undefined;
    })
    .catch((reason: unknown) => {
      grammarLoads.delete(grammar);
      throw reason;
    });
  grammarLoads.set(grammar, started);

  return started;
}
