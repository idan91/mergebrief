import { expect, it } from "vitest";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
} from "../../../src/explanation/answer";
import {
  buildExplanationPackets,
  createWireMeter,
  type ExplanationPacketInput,
} from "../../../src/explanation/packet";

const meter = createWireMeter(1_000, {
  framingTokens: 0,
  enforcesInputLimit: true,
});
const MAX_TOKENS = 60_000;
const PULL_REQUESTS = 40;
const MULTIPLIER = 48_271;
const MODULUS = 2_147_483_647;
/** A row of quotes takes twice its length once a request escapes it. */
const ROWS = [
  "a".repeat(60),
  '"'.repeat(60),
  "é".repeat(40),
  "b".repeat(3_000),
];
const FILE_CHARS = [2_000, 12_000, 60_000, 110_000];

/** The same numbers for the same seed, so a failure can be run again. */
function makePicker(seed: number) {
  let state = seed;
  const pickNumber = (min: number, max: number) => {
    state = (state * MULTIPLIER) % MODULUS;
    return min + (state % (max - min + 1));
  };
  const pickOne = <Value>(values: readonly Value[]): Value => {
    const value = values[pickNumber(0, values.length - 1)];
    expect.assert(value !== undefined);
    return value;
  };
  return { pickNumber, pickOne };
}

function writeFile(path: string, rows: number, row: string): string {
  return `diff --git a/${path} b/${path}
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/${path}
@@ -0,0 +1,${rows} @@
${`+${row}\n`.repeat(rows)}`;
}

function makePullRequest(seed: number) {
  const { pickNumber, pickOne } = makePicker(seed);
  const count = pickOne([1, 2, 3, 6, 25]);
  const files = Array.from({ length: count }, (_, index) => {
    const row = pickOne(ROWS);
    const chars = pickNumber(1, pickOne(FILE_CHARS));
    const added = Math.ceil(chars / (row.length + 1));
    return { path: `${index}.ts`, added, row };
  });
  const paths = files.map(({ path }) => path);
  const groups = Array.from({ length: pickNumber(0, 24) }, () => ({
    title: '"'.repeat(pickNumber(1, 300)),
    summary: '"'.repeat(pickNumber(0, 300)),
    files: [pickOne(paths), pickOne(paths)],
  }));
  const input: ExplanationPacketInput = {
    prompt: EXPLANATION_PROMPT,
    title: "Update",
    description: "A change.",
    repo: "octo/hello",
    guides: [],
    baseSha: "a".repeat(40),
    mergeBaseSha: "b".repeat(40),
    headSha: "c".repeat(40),
    complete: true,
    expectedFileCount: files.length,
    additions: files.reduce((sum, { added }) => sum + added, 0),
    deletions: 0,
    diff: files
      .map(({ path, added, row }) => writeFile(path, added, row))
      .join(""),
    groups,
  };
  return { files, input };
}

async function build(input: ExplanationPacketInput) {
  const built = await buildExplanationPackets(
    input,
    EXPLANATION_PROMPT_SHA256,
    meter,
    MAX_TOKENS,
  );
  expect.assert(built.ok, built.ok ? "" : built.error);
  return built.value;
}

it.each(Array.from({ length: PULL_REQUESTS }, (_, index) => index + 1))(
  "keeps the rules of a split for random pull request %i",
  async (seed) => {
    const { files, input } = makePullRequest(seed);

    const { packets, unread } = await build(input);

    const covered = [...packets.map(({ covers }) => covers), ...unread];
    const paths = files.map(({ path }) => path);
    expect(covered.flatMap((part) => part.files).toSorted()).toEqual(
      paths.toSorted(),
    );
    const sizes = packets.map(({ inputTokens }) => inputTokens);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_TOKENS);

    // Without the rows of the files it names, it needs no fewer packets.
    const named = new Set([
      ...packets.flatMap(({ shortened }) => shortened),
      ...unread.flatMap((part) => part.files),
    ]);
    const shortened = files
      .filter(({ path }) => named.has(path))
      .map(({ path, added }) => ({ path, added, removed: 0 }));
    const { packets: rest } = await build({ ...input, shortened });
    expect(rest).toHaveLength(packets.length);
  },
);
