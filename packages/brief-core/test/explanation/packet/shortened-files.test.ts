import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildExplanationPacket,
  listShortenedFiles,
  PacketFailures,
  type ExplanationPacketInput,
  type ShortenedPatch,
} from "../../../src/explanation/packet";

const PROMPT = "Explain.\n";
const PROMPT_DIGEST = createHash("sha256").update(PROMPT).digest("hex");
const SNAPSHOT = "meta/snapshot.json";
const SNAPSHOT_PATCH = `diff --git a/${SNAPSHOT} b/${SNAPSHOT}
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/${SNAPSHOT}
@@ -0,0 +1,2 @@
+{
+}
`;
const NOTE_PATCH = `diff --git a/note b/note
index 1111111..2222222 100644
--- a/note
+++ b/note
@@ -2 +2 @@
-before
+after
`;
const SHORTENED: ShortenedPatch = { path: SNAPSHOT, added: 2, removed: 0 };

function buildPacket(change: Partial<ExplanationPacketInput> = {}) {
  const input: ExplanationPacketInput = {
    prompt: PROMPT,
    title: "Update",
    description: "A change.",
    repo: "octo/hello",
    guides: [],
    baseSha: "a".repeat(40),
    mergeBaseSha: "b".repeat(40),
    headSha: "c".repeat(40),
    complete: true,
    expectedFileCount: 2,
    additions: 3,
    deletions: 1,
    diff: SNAPSHOT_PATCH + NOTE_PATCH,
    shortened: [SHORTENED],
    ...change,
  };
  const built = buildExplanationPacket(input, PROMPT_DIGEST, {
    framingTokens: 0,
    enforcesInputLimit: true,
    measurePacket: (packet) => packet.length,
  });
  if (!built.ok) {
    throw new Error(built.error);
  }
  return built.value;
}

describe("buildExplanationPacket", () => {
  it("names a generated file and leaves its rows out", () => {
    const { packet, sourceMap, shortened } = buildPacket();

    expect(packet).toBe(`Explain.

Title: "Update"
Description: "A change."
Shortened: [{"file":"${SNAPSHOT}","added":2,"removed":0}]

1 diff --git a/${SNAPSHOT} b/${SNAPSHOT}
2 new file mode 100644
3 index 0000000..2222222
4 --- /dev/null
5 +++ b/${SNAPSHOT}
6 diff --git a/note b/note
7 index 1111111..2222222 100644
8 --- a/note
9 +++ b/note
10 @@ -2 +2 @@
11 -before
12 +after
`);
    expect([...sourceMap.keys()]).toEqual([11, 12]);
    expect(shortened).toEqual([SNAPSHOT]);
  });

  it.each([
    ["a line", 1, 70_000],
    ["a file", 100, 50_000],
    ["a count of lines", 100_001, 1],
  ])("reads around a generated file with %s too long", (_name, rows, chars) => {
    const body = `+${"x".repeat(chars)}\n`.repeat(rows);
    const patch = SNAPSHOT_PATCH.replace(
      "+1,2 @@\n+{\n+}\n",
      () => `+1,${rows} @@\n${body}`,
    );
    const built = buildPacket({
      diff: patch + NOTE_PATCH,
      additions: rows + 1,
      shortened: [{ ...SHORTENED, added: rows }],
    });

    expect(built.shortened).toEqual([SNAPSHOT]);
    expect([...built.sourceMap.keys()]).toEqual([11, 12]);
  });

  it("still refuses a generated file whose hunks do not add up", () => {
    const patch = SNAPSHOT_PATCH.replace("+1,2 @@", "+1,3 @@");

    expect(() => buildPacket({ diff: patch + NOTE_PATCH })).toThrow(
      PacketFailures.INVALID_COMPARISON,
    );
  });

  it("asks for no point about a group with only generated files", () => {
    const title = "Refresh schema snapshot";
    const group = { title, summary: "" };
    const other = { title: "Reword the note", summary: "", files: ["note"] };
    const files = [SNAPSHOT];
    const readTitleChanges = (groups: ExplanationPacketInput["groups"]) =>
      buildPacket({ title, groups }).titleChanges;

    expect(readTitleChanges([{ ...group, files }, other])).toEqual([]);
    const mixed = { ...group, files: [...files, "note"] };
    expect(readTitleChanges([mixed, other])).toEqual([1]);
    expect(readTitleChanges([group, other])).toEqual([1]);
  });

  it.each([
    ["the brief missed an added line", { ...SHORTENED, added: 1 }],
    ["the brief counts a line it never removed", { ...SHORTENED, removed: 1 }],
    ["the patch has no such file", { ...SHORTENED, path: "other.json" }],
  ])("keeps every row when %s", (_reason, patch) => {
    const { packet, shortened } = buildPacket({ shortened: [patch] });

    expect(packet).toContain("+{\n");
    expect(packet).not.toContain("Shortened:");
    expect(shortened).toEqual([]);
  });

  it("sends nothing when only generated files changed", () => {
    const build = () =>
      buildPacket({
        diff: SNAPSHOT_PATCH,
        expectedFileCount: 1,
        additions: 2,
        deletions: 0,
      });

    expect(build).toThrow(PacketFailures.NO_SOURCE_ROWS);
  });
});

describe("listShortenedFiles", () => {
  const chunk = {
    file: SNAPSHOT,
    concern: "generated",
    riskSurface: ["schema-adjacent"],
    loc: { added: 1, deleted: 0 },
  } as const;

  it("adds up the chunks of a generated file", () => {
    expect(listShortenedFiles([chunk, chunk])).toEqual([SHORTENED]);
  });

  it("leaves out a file with a chunk that is not generated", () => {
    const code = { ...chunk, concern: "implementation" } as const;

    expect(listShortenedFiles([chunk, code])).toEqual([]);
  });

  it.each([
    "touches-auth",
    "removes-validation",
    "relaxes-permissions",
    "adds-secret",
    "changes-package-source",
  ] as const)("leaves out a file flagged %s", (attribute) => {
    const flagged = { ...chunk, riskSurface: [attribute] };

    expect(listShortenedFiles([chunk, flagged])).toEqual([]);
  });
});
