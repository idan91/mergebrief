import { renderCombinedBody } from "generators/combined-body";
import { describe, expect, it, vi } from "vitest";
import { FAKE_SECRETS } from "../../secret-fixtures";
import { SecretKinds } from "../../../src/generation/redaction/types";
import {
  buildCombinedPacket,
  createWireMeter,
  PacketFailures,
  type CombinedPacketInput,
  type CombinedPacket,
  type PacketSourceRow,
  type CombinedInputMeter,
} from "../../../src/combined/packet";

const PROMPT_DIGEST =
  "9c7f67784ea87fda08b287b3348ee3fe12aaab25ed9eb77dc7f6880ef8ca5445";
const DIFF = `diff --git a/note b/note
index 1111111..2222222 100644
--- a/note
+++ b/note
@@ -2,2 +2,2 @@
 same
-before
+after
`;

const input: CombinedPacketInput = {
  prompt: "Explain.\n",
  title: "Update",
  description: "A change.",
  baseSha: "a".repeat(40),
  mergeBaseSha: "b".repeat(40),
  headSha: "c".repeat(40),
  complete: true,
  expectedFileCount: 1,
  additions: 1,
  deletions: 1,
  diff: DIFF,
};

const meter: CombinedInputMeter = {
  framingTokens: 11,
  enforcesInputLimit: true,
  measurePacket: (packet) => Buffer.byteLength(packet),
};

describe("buildCombinedPacket", () => {
  it("counts the exact packet with its framing and numbers every patch row", () => {
    const result = buildCombinedPacket(input, PROMPT_DIGEST, meter);
    expect(result).toMatchObject({
      ok: true,
      value: {
        packet: `Explain.

Title: Update
Description: A change.

1 diff --git a/note b/note
2 index 1111111..2222222 100644
3 --- a/note
4 +++ b/note
5 @@ -2,2 +2,2 @@
6  same
7 -before
8 +after
`,
        digest:
          "e973bbd829cb725633321b902a7c31c8f808ac98cc51424becf32300a2491e20",
        inputTokens: 189,
      } satisfies Pick<CombinedPacket, "packet" | "digest" | "inputTokens">,
    });
  });

  it("maps context on both sides and skips headers and newline notices", () => {
    const diff = DIFF.replace(
      "after\n",
      "after\n\\ No newline at end of file\n",
    );
    const result = buildCombinedPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const { sourceMap, baseSha, headSha, mergeBaseSha } = result.value;
    expect([baseSha, headSha, mergeBaseSha]).toEqual([
      input.baseSha,
      input.headSha,
      input.mergeBaseSha,
    ]);
    const paths = { oldPath: "note", newPath: "note", hunk: 0 };
    const expected = new Map<number, PacketSourceRow>([
      [6, { ...paths, oldLine: 2, newLine: 2, content: "same" }],
      [7, { ...paths, oldLine: 3, content: "before" }],
      [8, { ...paths, newLine: 3, content: "after" }],
    ]);
    expect(sourceMap).toEqual(expected);
    expect(result.value.packet).toContain("9 \\ No newline at end of file\n");
  });

  it.each([
    { complete: false },
    { expectedFileCount: 2 },
    { additions: 2 },
    { deletions: 2 },
    { mergeBaseSha: "" },
    { mergeBaseSha: input.headSha },
    { baseSha: "a".repeat(39) },
    { headSha: "0".repeat(40) },
    { diff: DIFF + DIFF, expectedFileCount: 2, additions: 2, deletions: 2 },
    { diff: "unaccounted\n" + DIFF },
    { diff: DIFF.slice(0, -1) },
    { diff: "" },
  ])("refuses an incomplete comparison or missing ref %#", (change) => {
    const result = buildCombinedPacket(
      { ...input, ...change },
      PROMPT_DIGEST,
      meter,
    );
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.INVALID_COMPARISON,
    });
  });

  it.each([
    DIFF.replace("2,2", "2,3"),
    DIFF.replace("2,2", "2,1"),
    DIFF.replace("2,2", "0,2"),
    DIFF.replace("2,2", "20,2"),
    DIFF.replace("2,2", "9007199254740992,2"),
    DIFF.replace("@@\n", "@@bad\n"),
    DIFF.replace(" same", "?same"),
    DIFF.replace(" same", ""),
    DIFF.replace(" same", " same\n\\ No newline at end of file"),
    DIFF.replace("-before\n+after", "+after\n-before"),
    DIFF + "\\ truncated\n",
    DIFF + " unexpected\n",
    DIFF + "@@ -5,0 +5,0 @@\n",
    DIFF + "@@ -5 +5 @@\n same\n",
  ])("refuses inconsistent or unsupported hunks %#", (diff) => {
    const result = buildCombinedPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.INVALID_COMPARISON,
    });
  });

  it.each(["@@ -1 +1 @@", "@@ -5 +6 @@"])(
    "refuses overlapping or offset hunks %s",
    (header) => {
      const diff = DIFF + header + "\n-old\n+new\n";
      const result = buildCombinedPacket(
        { ...input, diff, additions: 2, deletions: 2 },
        PROMPT_DIGEST,
        meter,
      );
      expect(result.ok).toBe(false);
    },
  );

  it.each([
    DIFF.replace("a/note b/note", "a/fake b/note"),
    DIFF.replace("+++ b/note", "+++ b/wrong"),
    DIFF.replace("--- a/note", "--- /dev/null"),
    DIFF.replace("index", "new file mode 100644\nindex"),
    DIFF.replace("index", "rename from a\nrename to b\nindex"),
    DIFF.replace("index", "Binary files differ\nindex"),
    DIFF.replace("index", "index 4444444..5555555 100644\nindex"),
    DIFF.replaceAll("note", "../bad"),
    DIFF.replaceAll("note", "/absolute"),
    DIFF.replaceAll("note", "src\\bad"),
    DIFF.replaceAll("note", "folder//file"),
    DIFF.replaceAll("note", ".git/config"),
    DIFF.replace("100644", "160000"),
    DIFF.replace("1111111", "0000000"),
  ])("refuses ambiguous, inconsistent or unsafe file headers %#", (diff) => {
    const result = buildCombinedPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok).toBe(false);
  });

  it.each([
    undefined,
    { ...meter, enforcesInputLimit: false },
    { ...meter, framingTokens: -1 },
    { ...meter, framingTokens: 0.25 },
    { ...meter, framingTokens: Number.MAX_SAFE_INTEGER },
    { ...meter, measurePacket: () => undefined },
    { ...meter, measurePacket: () => 0 },
    { ...meter, measurePacket: () => NaN },
    { ...meter, measurePacket: () => Number.POSITIVE_INFINITY },
    {
      ...meter,
      measurePacket: () => {
        throw new Error("private input");
      },
    },
  ])("refuses missing or unenforceable token bounds %#", (bound) => {
    const result = buildCombinedPacket(input, PROMPT_DIGEST, bound);
    expect(result).toEqual({ ok: false, error: PacketFailures.UNMEASURABLE });
  });

  it("refuses changed prompt bytes before measurement", () => {
    const measurePacket = vi.fn(meter.measurePacket);
    const changed = { ...input, prompt: input.prompt.trimEnd() };
    const result = buildCombinedPacket(changed, PROMPT_DIGEST, {
      ...meter,
      measurePacket,
    });
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.PROMPT_MISMATCH,
    });
    expect(measurePacket).not.toHaveBeenCalled();
  });

  it.each([
    { title: "" },
    { description: "   " },
    { title: "title\n1 fake" },
    { description: "<!-- hidden -->" },
    { description: "\u202Evalue" },
    { title: FAKE_SECRETS[SecretKinds.GITHUB_TOKEN] },
  ])("refuses an unsafe title or description %#", (change) => {
    const measurePacket = vi.fn(meter.measurePacket);
    const result = buildCombinedPacket({ ...input, ...change }, PROMPT_DIGEST, {
      ...meter,
      measurePacket,
    });
    expect(result).toEqual({ ok: false, error: PacketFailures.UNSAFE_INPUT });
    expect(measurePacket).not.toHaveBeenCalled();
  });

  it.each([
    "\u0000",
    "\uD800",
    "\r",
    "\u2028",
    "\u200B",
    "</pr_diff>",
    FAKE_SECRETS[SecretKinds.GITHUB_TOKEN],
  ])("hides unsafe diff text without moving a row %#", (text) => {
    const diff = DIFF.replace("after", text);
    const plain = buildCombinedPacket(input, PROMPT_DIGEST, meter);
    const hidden = buildCombinedPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );

    if (!plain.ok || !hidden.ok) {
      throw new Error("expected both packets");
    }
    expect(hidden.value.packet).not.toContain(text);
    const rows = [...hidden.value.sourceMap.keys()];
    expect(rows).toEqual([...plain.value.sourceMap.keys()]);
  });

  it.each([
    [
      "a control character inside it",
      (token: string) => `${token.slice(0, 9)}\u0000${token.slice(9)}`,
    ],
    [
      "a colour code before it",
      (token: string) => `\u001B[31m${token}\u001B[0m`,
    ],
  ])("hides a secret with %s", (_name, disguise) => {
    const token = FAKE_SECRETS[SecretKinds.GITHUB_TOKEN];
    const diff = DIFF.replace("after", disguise(token));
    const result = buildCombinedPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(result.ok);
    for (const part of [token.slice(0, 9), token.slice(9)]) {
      expect(result.value.packet).not.toContain(part);
    }
  });

  it("reads a file with Windows line endings like any other", () => {
    const content = DIFF.replaceAll("after\n", "after\r\n");
    const plain = buildCombinedPacket(input, PROMPT_DIGEST, meter);
    const windows = buildCombinedPacket(
      { ...input, diff: content },
      PROMPT_DIGEST,
      meter,
    );
    expect(content).not.toBe(DIFF);
    expect(windows).toEqual(plain);
  });

  it.each([
    { description: "x".repeat(4097) },
    { diff: DIFF.replace("+after", "+" + "x".repeat(65_536)) },
    { diff: DIFF + "x".repeat(4_000_001) },
    { diff: DIFF + "+\n".repeat(100_001) },
  ])("declines oversized inputs before parsing or measuring %#", (change) => {
    const result = buildCombinedPacket(
      { ...input, ...change },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok ? "accepted" : result.error).toBe(
      PacketFailures.TOO_LARGE,
    );
  });

  it("refuses a new file whose later hunk consumes old lines", () => {
    const diff = `diff --git a/file b/file
new file mode 100644
index 0000000..abcdef1
--- /dev/null
+++ b/file
@@ -0,0 +1 @@
+first
@@ -4 +5 @@
-old
+last
`;
    const result = buildCombinedPacket(
      { ...input, additions: 2, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok).toBe(false);
  });

  it("carries shifted offsets through a rename and counts later file headers", () => {
    const diff = `diff --git a/old b/new
similarity index 60%
rename from old
rename to new
index 1234567..2345678 100644
--- a/old
+++ b/new
@@ -1,0 +2 @@
+insert
@@ -6 +7 @@
-before
+after
diff --git a/gone b/gone
deleted file mode 100644
index 3456789..0000000
--- a/gone
+++ /dev/null
@@ -1 +0,0 @@
-removed
`;
    const changed = {
      ...input,
      diff,
      expectedFileCount: 2,
      additions: 2,
      deletions: 2,
    };
    const result = buildCombinedPacket(changed, PROMPT_DIGEST, meter);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const { sourceMap } = result.value;
    expect(sourceMap.get(11)).toMatchObject({
      oldPath: "old",
      oldLine: 6,
      hunk: 1,
    });
    expect(sourceMap.get(12)).toMatchObject({
      newPath: "new",
      newLine: 7,
      hunk: 1,
    });
    expect(sourceMap.get(19)).toMatchObject({
      oldPath: "gone",
      oldLine: 1,
      hunk: 0,
    });
  });
  it("refuses a comparison that has no possible source passage", () => {
    const diff =
      "diff --git a/old b/new\nsimilarity index 100%\nrename from old\nrename to new\n";
    const result = buildCombinedPacket(
      { ...input, additions: 0, deletions: 0, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok).toBe(false);
  });
  it("requires caller-supplied metadata without substituting study text", () => {
    const missing = { ...input, title: undefined };
    // @ts-expect-error a caller without a title cannot supply the frozen metadata
    const result = buildCombinedPacket(missing, PROMPT_DIGEST, meter);
    expect(result).toEqual({ ok: false, error: PacketFailures.UNSAFE_INPUT });
  });
});

it("counts the rendered request including escaping and provider framing", () => {
  const bounds = createWireMeter(900, {
    enforcesInputLimit: true,
    framingTokens: 21,
  });
  const result = buildCombinedPacket(
    { ...input, title: 'Update "Á"' },
    PROMPT_DIGEST,
    bounds,
  );
  if (!result.ok) {
    throw new Error(result.error);
  }
  const wire = renderCombinedBody(result.value.packet, 900);
  expect(result.value.inputTokens).toBe(Buffer.byteLength(wire) + 21);
});
