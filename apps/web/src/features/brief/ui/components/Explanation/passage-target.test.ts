import { expect, it } from "vitest";
import { makeChunk, makeExplanationResult } from "../../../test-utils/fixtures";
import { hasPassageDraft, resolvePassage } from "./passage-target";

const scope = { base: "aaa", head: "bbb" };
const result = makeExplanationResult(scope, "2026-12-20T12:00:00.000Z");
const passage = {
  ...result.answer.outcomes[0]!.first,
  endLine: 5,
  endId: 2,
  lines: ["poll();", "retry();"],
};
const chunk = {
  ...makeChunk(),
  file: passage.path,
  diff: [
    { kind: "add" as const, content: "poll();", newLine: 4 },
    { kind: "add" as const, content: "retry();", newLine: 5 },
  ],
};

const files = [{ path: passage.path }];
const source = { chunks: [chunk], files, scope, result };

it("opens only the exact lines at this revision", () => {
  expect(resolvePassage(source, passage)).toEqual({
    chunkId: chunk.id,
    side: "new",
    startLine: 4,
    endLine: 5,
  });
  const later = { ...source, scope: { ...scope, head: "ccc" } };
  expect(resolvePassage(later, passage)).toBeUndefined();
  const elsewhere = { ...passage, path: "other.ts" };
  expect(resolvePassage(source, elsewhere)).toBeUndefined();
  const changed = { ...passage, lines: ["poll();", "cancel();"] };
  expect(resolvePassage(source, changed)).toBeUndefined();
});

it("takes the first of two chunks that show the same lines", () => {
  const chunks = [chunk, { ...chunk, id: "another" }];
  const target = resolvePassage({ ...source, chunks }, passage);
  expect(target?.chunkId).toBe(chunk.id);
});

it("opens the lines a chunk shows of a longer passage", () => {
  const context = { kind: "ctx" as const, content: "stop();", newLine: 6 };
  const longer = {
    ...passage,
    endLine: 7,
    lines: ["poll();", "retry();", "stop();", "}"],
  };
  const next = { ...chunk, id: "next", diff: [context] };
  const chunks = [next, chunk];
  expect(resolvePassage({ ...source, chunks }, longer)).toEqual({
    chunkId: chunk.id,
    side: "new",
    startLine: 4,
    endLine: 5,
  });
});

it("opens the nearest chunk when the diff folds the passage away", () => {
  const far = {
    ...chunk,
    id: "far",
    diff: [{ kind: "add" as const, content: "far();", newLine: 90 }],
  };
  const near = {
    ...chunk,
    id: "near",
    diff: [{ kind: "add" as const, content: "near();", newLine: 12 }],
  };
  const target = resolvePassage({ ...source, chunks: [far, near] }, passage);
  expect(target).toMatchObject({ chunkId: "near", startLine: 4, endLine: 5 });
});

it("names a chunk before its lines have loaded", () => {
  const { diff: _diff, ...unloaded } = chunk;
  const other = {
    ...unloaded,
    id: "other",
    addedRanges: [],
    removedRanges: [],
  };
  const holder = { ...unloaded, addedRanges: [{ start: 4, end: 5 }] };
  const waiting = { ...source, chunks: [other, holder] };
  expect(resolvePassage(waiting, passage)?.chunkId).toBe(chunk.id);
  const apart = { ...passage, startLine: 40, endLine: 41 };
  expect(resolvePassage(waiting, apart)?.chunkId).toBe("other");
});

const old = { ...passage, side: "old" as const, ref: "merge" };
const removed = {
  ...chunk,
  diff: chunk.diff.map((row) => ({
    kind: "del" as const,
    content: row.content,
    oldLine: row.newLine,
  })),
};
const before = {
  ...source,
  chunks: [removed],
  result: { ...result, mergeBaseSha: "merge" },
};

it("checks old lines against the merge base", () => {
  expect(resolvePassage(before, old)?.side).toBe("old");
  const wrongBase = { ...old, ref: scope.base };
  expect(resolvePassage(before, wrongBase)).toBeUndefined();
});

it("follows a renamed file's old lines to its new name", () => {
  const renamed = {
    ...before,
    chunks: [{ ...removed, file: "renamed.ts" }],
    files: [{ path: "renamed.ts", previousPath: old.path }],
  };
  expect(resolvePassage(renamed, old)?.chunkId).toBe(chunk.id);
});

it("shows only a private draft with matching text and coordinates", () => {
  const target = resolvePassage(source, passage)!;
  const anchor = {
    ...target,
    kind: "line" as const,
    file: chunk.file,
    rowIds: [],
    selectedText: passage.lines.join("\n"),
  };
  const draft = {
    id: "draft",
    status: "draft" as const,
    collapsed: false,
    body: "Test",
    anchor,
  };
  expect(hasPassageDraft([draft], passage, target)).toBe(true);
  expect(
    hasPassageDraft([{ ...draft, status: "submitted" }], passage, target),
  ).toBe(false);
  expect(
    hasPassageDraft(
      [{ ...draft, anchor: { ...anchor, startSide: "old" } }],
      passage,
      target,
    ),
  ).toBe(false);
  expect(
    hasPassageDraft(
      [{ ...draft, anchor: { ...anchor, selectedText: "old" } }],
      passage,
      target,
    ),
  ).toBe(false);
});

it("knows a draft on the part of a passage its chunk shows", () => {
  const longer = {
    ...passage,
    startLine: 3,
    lines: ["start();", ...passage.lines],
  };
  const target = resolvePassage(source, longer)!;
  const anchor = {
    ...target,
    kind: "line" as const,
    file: chunk.file,
    rowIds: [],
    selectedText: "poll();\nretry();",
  };
  const draft = {
    id: "draft",
    status: "draft" as const,
    collapsed: false,
    body: "Test",
    anchor,
  };
  expect(hasPassageDraft([draft], longer, target)).toBe(true);
});
