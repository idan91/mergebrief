import { DiffSides } from "types";
import { CommentAnchorKinds } from "types/comments";
import { describe, expect, it } from "vitest";
import { shapeDraftAnchor } from "./draft-write";

const RANGE = {
  filePath: "src/app.ts",
  side: DiffSides.NEW,
  startLine: 10,
  endLine: 12,
};

const STORED_RANGE = {
  kind: CommentAnchorKinds.LINE,
  file: "src/app.ts",
  side: DiffSides.NEW,
  startLine: 10,
  endLine: 12,
};

describe("shapeDraftAnchor", () => {
  it("drops a start side equal to the side", () => {
    expect(
      shapeDraftAnchor({ ...RANGE, startSide: DiffSides.NEW }),
    ).toStrictEqual(STORED_RANGE);
  });

  it("keeps a start side on the other side", () => {
    expect(
      shapeDraftAnchor({ ...RANGE, startSide: DiffSides.OLD }),
    ).toStrictEqual({ ...STORED_RANGE, startSide: DiffSides.OLD });
  });
});
