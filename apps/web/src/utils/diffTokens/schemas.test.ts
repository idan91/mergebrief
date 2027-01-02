import { describe, expect, it } from "vitest";

import { replyEnvelopeSchema, workerRequestSchema } from "./schemas";
import { DiffLineKinds } from "types/diff-lines";
import {
  GrammarNames,
  type TokenizeRequest,
  TokenizeModes,
  TokenMessageKinds,
  type TokensReply,
  type WarmRequest,
} from "./types";

const TOKENIZE_REQUEST: TokenizeRequest = {
  kind: TokenMessageKinds.TOKENIZE,
  requestId: 3,
  sourceId: "chunk-1",
  grammar: GrammarNames.TYPESCRIPT,
  mode: TokenizeModes.HUNK,
  rows: [
    { kind: DiffLineKinds.HUNK, content: "@@ -1 +1 @@" },
    { kind: DiffLineKinds.ADD, content: "const a = 1;" },
  ],
};

const WARM_REQUEST: WarmRequest = {
  kind: TokenMessageKinds.WARM,
  grammars: [GrammarNames.TSX, GrammarNames.SCSS],
};

const TOKENS_REPLY: TokensReply = {
  kind: TokenMessageKinds.TOKENS,
  requestId: 3,
  sourceId: "chunk-1",
  tokensByRow: [[1, [{ text: "const", classId: 4 }]]],
  tokenizeMs: 3,
};

describe("workerRequestSchema", () => {
  it("round-trips a warm request", () => {
    expect(workerRequestSchema.parse(WARM_REQUEST)).toEqual(WARM_REQUEST);
  });

  it("carries a row's file line numbers, zero included", () => {
    const rows = [
      { kind: DiffLineKinds.CTX, content: "a", oldLine: 0, newLine: 9 },
      { kind: DiffLineKinds.ADD, content: "b", newLine: 10 },
    ];

    expect(
      workerRequestSchema.parse({ ...TOKENIZE_REQUEST, rows }),
    ).toMatchObject({ rows });
  });

  it("rejects a row whose line number is negative", () => {
    const rows = [{ kind: DiffLineKinds.ADD, content: "b", newLine: -1 }];

    expect(
      workerRequestSchema.safeParse({ ...TOKENIZE_REQUEST, rows }).success,
    ).toBe(false);
  });

  it("rejects a row kind outside the diff vocabulary", () => {
    const parsed = workerRequestSchema.safeParse({
      ...TOKENIZE_REQUEST,
      rows: [{ kind: "expanded", content: "x" }],
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects a grammar we ship no loader for", () => {
    const parsed = workerRequestSchema.safeParse({
      ...TOKENIZE_REQUEST,
      grammar: "cobol",
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects a negative request id", () => {
    const parsed = workerRequestSchema.safeParse({
      ...TOKENIZE_REQUEST,
      requestId: -1,
    });

    expect(parsed.success).toBe(false);
  });
});

describe("replyEnvelopeSchema", () => {
  it("reads the routing fields of a tokens reply", () => {
    expect(replyEnvelopeSchema.parse(TOKENS_REPLY)).toEqual({
      kind: TokenMessageKinds.TOKENS,
      requestId: 3,
      sourceId: "chunk-1",
      tokenizeMs: 3,
    });
  });

  it("accepts a tokens reply it never walks the tokens of", () => {
    const parsed = replyEnvelopeSchema.safeParse({
      ...TOKENS_REPLY,
      tokensByRow: "not an array at all",
    });

    expect(parsed.success).toBe(true);
  });
});
