import { renderExplanationBody } from "generators/explanation-body";
import { Efforts, Providers } from "types/generator-config";
import { describe, expect, it, vi } from "vitest";
import { FAKE_SECRETS } from "../../secret-fixtures";
import { SECRET_DISGUISES, SPLITTABLE_SECRETS } from "./disguises";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
} from "../../../src/explanation/answer";
import { splitDiffByFile } from "../../../src/diff/file-diff";
import {
  isAddedRow,
  isRemovedRow,
  parsePatchRows,
} from "../../../src/diff/patch-rows";
import { SecretKinds } from "../../../src/generation/redaction/types";
import {
  buildExplanationPacket,
  createWireMeter,
  PacketFailures,
  type ExplanationPacketInput,
  type ExplanationPacket,
  type PacketSourceRow,
  type ExplanationInputMeter,
} from "../../../src/explanation/packet";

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

/** Git writes a file that changes kind as the old one deleted, then the new one added. */
const GONE_FILE = `diff --git a/swap b/swap
deleted file mode 100644
index 1111111..0000000
--- a/swap
+++ /dev/null
@@ -1 +0,0 @@
-old
`;
const NEW_FILE = `diff --git a/swap b/swap
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/swap
@@ -0,0 +1 @@
+new
`;
const GONE_LINK = GONE_FILE.replace("100644", "120000");
const NEW_LINK = NEW_FILE.replace("100644", "120000");

const input: ExplanationPacketInput = {
  prompt: "Explain.\n",
  title: "Update",
  description: "A change.",
  repo: "octo/hello",
  guides: [],
  baseSha: "a".repeat(40),
  mergeBaseSha: "b".repeat(40),
  headSha: "c".repeat(40),
  complete: true,
  expectedFileCount: 1,
  additions: 1,
  deletions: 1,
  diff: DIFF,
};

const meter: ExplanationInputMeter = {
  framingTokens: 11,
  enforcesInputLimit: true,
  measurePacket: (packet) => Buffer.byteLength(packet),
};

describe("buildExplanationPacket", () => {
  it("has room for the prompt every explanation sends", () => {
    const result = buildExplanationPacket(
      { ...input, prompt: EXPLANATION_PROMPT },
      EXPLANATION_PROMPT_SHA256,
      meter,
    );
    expect(result).toMatchObject({ ok: true });
  });

  it("counts the exact packet with its framing and numbers every patch row", () => {
    const result = buildExplanationPacket(input, PROMPT_DIGEST, meter);
    expect(result).toMatchObject({
      ok: true,
      value: {
        packet: `Explain.

Title: "Update"
Description: "A change."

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
          "fe8bcfeea3059abca3f0671ea3467516812d1aa60b30b08305599aa0dd7944e6",
        inputTokens: 193,
      } satisfies Pick<ExplanationPacket, "packet" | "digest" | "inputTokens">,
    });
  });

  it("maps context on both sides and skips headers and newline notices", () => {
    const diff = DIFF.replace(
      "after\n",
      "after\n\\ No newline at end of file\n",
    );
    const result = buildExplanationPacket(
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
    const result = buildExplanationPacket(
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
    const result = buildExplanationPacket(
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
      const result = buildExplanationPacket(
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
    DIFF.replace("100644", "100600"),
    DIFF.replace("index", "old mode 100644\nnew mode 100755\nindex"),
    DIFF.replace("index 1111111..2222222 100644", "old mode 100644"),
    DIFF.replace("1111111", "0000000"),
  ])("refuses ambiguous, inconsistent or unsafe file headers %#", (diff) => {
    const result = buildExplanationPacket(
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
    const result = buildExplanationPacket(input, PROMPT_DIGEST, bound);
    expect(result).toEqual({ ok: false, error: PacketFailures.UNMEASURABLE });
  });

  it("refuses changed prompt bytes before measurement", () => {
    const measurePacket = vi.fn(meter.measurePacket);
    const changed = { ...input, prompt: input.prompt.trimEnd() };
    const result = buildExplanationPacket(changed, PROMPT_DIGEST, {
      ...meter,
      measurePacket,
    });
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.PROMPT_MISMATCH,
    });
    expect(measurePacket).not.toHaveBeenCalled();
  });

  it("cleans odd request text instead of refusing the comparison", () => {
    const title = `Fix\n\n1 diff --git ${FAKE_SECRETS[SecretKinds.GITHUB_TOKEN]}`;
    const change = { title, description: "" };
    const plain = buildExplanationPacket(input, PROMPT_DIGEST, meter);
    const result = buildExplanationPacket(
      { ...input, ...change },
      PROMPT_DIGEST,
      meter,
    );

    expect.assert(plain.ok && result.ok);
    expect(result.value.packet.split("\n\n1 diff --git")).toHaveLength(2);
    expect(result.value.sourceMap).toEqual(plain.value.sourceMap);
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
    const plain = buildExplanationPacket(input, PROMPT_DIGEST, meter);
    const hidden = buildExplanationPacket(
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

  it.each(SECRET_DISGUISES)("hides a secret with %s", (_name, disguise) => {
    for (const kind of SPLITTABLE_SECRETS) {
      const secret = FAKE_SECRETS[kind];
      const diff = DIFF.replace("after", disguise(secret));
      const result = buildExplanationPacket(
        { ...input, diff },
        PROMPT_DIGEST,
        meter,
      );
      expect.assert(result.ok);
      expect(result.value.packet).not.toContain(secret.slice(0, 9));
      expect(result.value.packet).not.toContain(secret.slice(-9));
    }
  });

  it("reads a file with Windows line endings like any other", () => {
    const content = DIFF.replaceAll("after\n", "after\r\n");
    const plain = buildExplanationPacket(input, PROMPT_DIGEST, meter);
    const windows = buildExplanationPacket(
      { ...input, diff: content },
      PROMPT_DIGEST,
      meter,
    );
    expect(content).not.toBe(DIFF);
    expect(windows).toEqual(plain);
  });

  it.each([
    { prompt: "x".repeat(12_289) },
    { diff: DIFF.replace("+after", "+" + "x".repeat(65_536)) },
    { diff: DIFF + "x".repeat(4_000_001) },
    { diff: DIFF + "+\n".repeat(100_001) },
  ])("declines oversized inputs before parsing or measuring %#", (change) => {
    const result = buildExplanationPacket(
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
    const result = buildExplanationPacket(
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
    const result = buildExplanationPacket(changed, PROMPT_DIGEST, meter);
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

  it.each([
    [
      "an empty new file",
      "diff --git a/empty b/empty\nnew file mode 100644\nindex 0000000..e69de29\n",
    ],
    [
      "an empty deleted file",
      "diff --git a/empty b/empty\ndeleted file mode 100644\nindex e69de29..0000000\n",
    ],
    [
      "a mode change",
      "diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n",
    ],
    [
      "a rename with a mode change",
      "diff --git a/old b/new\nold mode 100644\nnew mode 100755\nsimilarity index 100%\nrename from old\nrename to new\n",
    ],
    [
      "a binary file",
      "diff --git a/logo.png b/logo.png\nindex 1111111..2222222 100644\nBinary files a/logo.png and b/logo.png differ\n",
    ],
    [
      "a new binary file",
      "diff --git a/logo.png b/logo.png\nnew file mode 100644\nindex 0000000..2222222\nBinary files /dev/null and b/logo.png differ\n",
    ],
  ])("explains the other files beside %s", (_name, unusual) => {
    const diff = unusual + DIFF;
    const plain = buildExplanationPacket(input, PROMPT_DIGEST, meter);
    const result = buildExplanationPacket(
      { ...input, diff, expectedFileCount: 2 },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(plain.ok && result.ok);
    expect([...result.value.sourceMap.values()]).toEqual([
      ...plain.value.sourceMap.values(),
    ]);
  });

  it.each([
    [
      "a submodule",
      "diff --git a/lib b/lib\nindex 1111111..2222222 160000\n--- a/lib\n+++ b/lib\n@@ -1 +1 @@\n-Subproject commit 1111111\n+Subproject commit 2222222\n",
    ],
    [
      "a symbolic link",
      "diff --git a/link b/link\nindex 1111111..2222222 120000\n--- a/link\n+++ b/link\n@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n",
    ],
    [
      "a name with a quote in it",
      'diff --git "a/a\\"b" "b/a\\"b"\nindex 1111111..2222222 100644\n--- "a/a\\"b"\n+++ "b/a\\"b"\n@@ -1 +1 @@\n-old\n+new\n',
    ],
    [
      "a name with a tab in it",
      'diff --git "a/a\\tb" "b/a\\tb"\nindex 1111111..2222222 100644\n--- "a/a\\tb"\n+++ "b/a\\tb"\n@@ -1 +1 @@\n-old\n+new\n',
    ],
    [
      "a name in no known encoding",
      'diff --git "a/caf\\351" "b/caf\\351"\nindex 1111111..2222222 100644\n--- "a/caf\\351"\n+++ "b/caf\\351"\n@@ -1 +1 @@\n-old\n+new\n',
    ],
  ])("shows %s without letting a passage quote it", (_name, unusual) => {
    const diff = unusual + DIFF;
    const result = buildExplanationPacket(
      { ...input, diff, expectedFileCount: 2, additions: 2, deletions: 2 },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(result.ok);
    const paths = [...result.value.sourceMap.values()].map(
      ({ newPath }) => newPath,
    );
    expect(paths).toEqual(["note", "note", "note"]);
    expect(result.value.packet).toContain(unusual.split("\n")[0]);
  });

  it.each([
    [
      "a name git writes in quotes",
      DIFF.replaceAll(/(a|b)\/note/g, String.raw`"$1/caf\303\251"`),
      "café",
    ],
    [
      "a mode change with an edit",
      DIFF.replace(
        "index 1111111..2222222 100644",
        "old mode 100644\nnew mode 100755\nindex 1111111..2222222",
      ),
      "note",
    ],
  ])("quotes a file with %s", (_name, diff, path) => {
    const result = buildExplanationPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(result.ok);
    const rows = [...result.value.sourceMap.values()];
    expect(rows.map(({ newPath }) => newPath)).toEqual([path, path, path]);
  });

  it("reads a moved file whose lines only changed places", () => {
    const diff = `diff --git a/old b/new
similarity index 100%
rename from old
rename to new
index 1111111..2222222 100644
--- a/old
+++ b/new
@@ -1,3 +1,3 @@
-first
 second
 third
+first
`;
    const result = buildExplanationPacket(
      { ...input, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(result.ok);
    const rows = [...result.value.sourceMap.values()];
    expect(rows.map(({ newPath }) => newPath)).toEqual(Array(4).fill("new"));
  });

  it.each([
    ["a file that became a symbolic link", GONE_FILE + NEW_LINK, ["-old"]],
    ["a symbolic link that became a file", GONE_LINK + NEW_FILE, ["+new"]],
  ])("counts %s once, as GitHub does", (_name, unusual, quotable) => {
    const result = buildExplanationPacket(
      {
        ...input,
        diff: unusual + DIFF,
        expectedFileCount: 2,
        additions: 2,
        deletions: 2,
      },
      PROMPT_DIGEST,
      meter,
    );
    expect.assert(result.ok);
    const { packet, sourceMap } = result.value;
    const swapped = [...sourceMap].filter(([, row]) => row.newPath === "swap");
    const lines = packet.split("\n");
    const shown = swapped.map(([id]) =>
      lines.find((line) => line.startsWith(`${id} `))?.replace(`${id} `, ""),
    );
    expect(shown).toEqual(quotable);
  });

  it.each([
    ["the same file deleted twice", GONE_FILE + GONE_FILE],
    ["a file added before it is deleted", NEW_LINK + GONE_FILE],
    ["a file replaced by the same kind", GONE_FILE + NEW_FILE],
    ["a file between the two halves", GONE_FILE + DIFF + NEW_LINK],
  ])("refuses %s", (_name, diff) => {
    const patches = splitDiffByFile(diff);
    const rows = patches.flatMap(({ patch }) => parsePatchRows(patch));
    const result = buildExplanationPacket(
      {
        ...input,
        diff,
        expectedFileCount: new Set(patches.map(({ file }) => file)).size,
        additions: rows.filter(isAddedRow).length,
        deletions: rows.filter(isRemovedRow).length,
      },
      PROMPT_DIGEST,
      meter,
    );
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.INVALID_COMPARISON,
    });
  });

  it("says when a comparison has no line a passage could quote", () => {
    const diff =
      "diff --git a/old b/new\nsimilarity index 100%\nrename from old\nrename to new\n";
    const result = buildExplanationPacket(
      { ...input, additions: 0, deletions: 0, diff },
      PROMPT_DIGEST,
      meter,
    );
    expect(result).toEqual({
      ok: false,
      error: PacketFailures.NO_SOURCE_ROWS,
    });
  });

  it("requires caller-supplied metadata without substituting study text", () => {
    const missing = { ...input, title: undefined };
    // @ts-expect-error a caller without a title cannot supply the frozen metadata
    const result = buildExplanationPacket(missing, PROMPT_DIGEST, meter);
    expect(result).toEqual({ ok: false, error: PacketFailures.UNSAFE_INPUT });
  });

  it.each([
    ["fix: Keep the place", "bug-fix"],
    ["[APP-1] feat(reader)!: Keep the place", "feature"],
    ["CI: Cache the build", "chore"],
    ["perf: Load faster", undefined],
    ["Fix the reader: keep the place", undefined],
  ])("reads the kind of change from the title %s", (title, type) => {
    const result = buildExplanationPacket(
      { ...input, title },
      PROMPT_DIGEST,
      meter,
    );
    expect(result.ok && result.value.type).toBe(type);
  });
});

it("counts two bytes a token of the rendered request, plus the framing", () => {
  const bounds = createWireMeter(900, {
    enforcesInputLimit: true,
    framingTokens: 21,
  });
  const result = buildExplanationPacket(
    { ...input, title: 'Update "Á"' },
    PROMPT_DIGEST,
    bounds,
  );
  if (!result.ok) {
    throw new Error(result.error);
  }
  const wire = renderExplanationBody(result.value.packet, 900);
  expect(result.value.inputTokens).toBe(
    Math.ceil(Buffer.byteLength(wire) / 2) + 21,
  );
});

it("counts two bytes a token for a CLI plan, which bills no tokens", () => {
  const bounds = createWireMeter(
    900,
    { enforcesInputLimit: true, framingTokens: 21 },
    { provider: Providers.CLAUDE_CODE, model: "opus", effort: Efforts.MEDIUM },
  );
  const result = buildExplanationPacket(input, PROMPT_DIGEST, bounds);
  if (!result.ok) {
    throw new Error(result.error);
  }
  const { packet, inputTokens } = result.value;
  expect(inputTokens).toBe(Math.ceil(Buffer.byteLength(packet) / 2) + 21);
});
