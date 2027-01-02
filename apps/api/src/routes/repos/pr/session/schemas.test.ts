import { CommentAnchorKinds } from "types/comments";
import { describe, expect, it } from "vitest";
import { anchorSchema, createDraftSchema } from "./schemas";

describe("anchorSchema file arm", () => {
  const fileAnchor = {
    kind: CommentAnchorKinds.FILE,
    filePath: "src/app.ts",
  };

  it("accepts a path with no line columns", () => {
    expect(anchorSchema.parse(fileAnchor)).toEqual(fileAnchor);
  });

  it("rejects mixing the file kind with a start line", () => {
    const mixed = { ...fileAnchor, startLine: 1 };

    expect(anchorSchema.safeParse(mixed).success).toBe(false);
  });
});

describe("createDraftSchema file arm", () => {
  it("accepts a File comment body with no span", () => {
    expect(
      createDraftSchema.parse({
        kind: CommentAnchorKinds.FILE,
        filePath: "src/app.ts",
        body: "on the file",
      }),
    ).toEqual({
      kind: CommentAnchorKinds.FILE,
      filePath: "src/app.ts",
      body: "on the file",
    });
  });

  it("rejects mixing the file kind with a partial span", () => {
    expect(
      createDraftSchema.safeParse({
        kind: CommentAnchorKinds.FILE,
        filePath: "src/app.ts",
        startLine: 10,
        body: "on the file",
      }).success,
    ).toBe(false);
  });
});
