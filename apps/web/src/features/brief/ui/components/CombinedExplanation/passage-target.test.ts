import { expect, it } from "vitest";
import { makeChunk, makeCombinedResult } from "../../../test-utils/fixtures";
import { hasPassageDraft, resolvePassage } from "./passage-target";

const scope = { base: "aaa", head: "bbb" };
const result = makeCombinedResult(scope, "2026-12-20T12:00:00.000Z");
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

it("opens only the complete exact range at this revision", () => {
  expect(resolvePassage([chunk], scope, result, passage)).toEqual({
    chunkId: chunk.id,
    side: "new",
    startLine: 4,
    endLine: 5,
  });
  expect(
    resolvePassage([chunk], { ...scope, head: "ccc" }, result, passage),
  ).toBeUndefined();
  expect(
    resolvePassage([chunk], scope, result, { ...passage, path: "other.ts" }),
  ).toBeUndefined();
  expect(
    resolvePassage([chunk], scope, result, {
      ...passage,
      lines: ["poll();", "cancel();"],
    }),
  ).toBeUndefined();
  expect(
    resolvePassage(
      [{ ...chunk, diff: chunk.diff.slice(0, 1) }],
      scope,
      result,
      passage,
    ),
  ).toBeUndefined();
  expect(
    resolvePassage(
      [chunk, { ...chunk, id: "another" }],
      scope,
      result,
      passage,
    ),
  ).toBeUndefined();
});
it("checks old lines against the merge base", () => {
  const old = { ...passage, side: "old" as const, ref: "merge" };
  const before = { ...result, mergeBaseSha: "merge" };
  const removed = {
    ...chunk,
    diff: chunk.diff.map((row) => ({
      kind: "del" as const,
      content: row.content,
      oldLine: row.newLine,
    })),
  };
  expect(resolvePassage([removed], scope, before, old)?.side).toBe("old");
  expect(
    resolvePassage([removed], scope, before, { ...old, ref: scope.base }),
  ).toBeUndefined();
});

it("shows only a private draft with matching text and coordinates", () => {
  const target = resolvePassage([chunk], scope, result, passage)!;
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
