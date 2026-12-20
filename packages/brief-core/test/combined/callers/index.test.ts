import { expect, it } from "vitest";
import { verifyCallers, type CallerBlob } from "../../../src/combined/callers";
import type { CombinedPacketInput } from "../../../src/combined/packet";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const OLD = "export const POLL_MS = 30_000;";
const NEW = "export const POLL_MS = 10_000;";
const EXPORT = "src/time.ts";
const CALLER = "src/pages/Brief.tsx";
const IMPORT = 'import { POLL_MS as delay } from "../time";';
const USE = IMPORT + "\nsetInterval(refresh, delay);";
const comparison: CombinedPacketInput = {
  baseSha: "c".repeat(40),
  mergeBaseSha: BASE,
  headSha: HEAD,
  complete: true,
  expectedFileCount: 1,
  additions: 1,
  deletions: 1,
  title: "Polling",
  description: "Use a shorter delay.",
  prompt: "",
  diff: `diff --git a/src/time.ts b/src/time.ts
index 1111111..2222222 100644
--- a/src/time.ts
+++ b/src/time.ts
@@ -1 +1 @@
-${OLD}
+${NEW}
`,
};
const index = { ref: HEAD, paths: [CALLER], truncated: false };

function makeBlob(ref: string, path: string, text: string): CallerBlob {
  return { ref, path, text, blobSha: path === EXPORT ? ref : "d".repeat(40) };
}

function makeSources(caller = USE) {
  return async (ref: string, path: string) => {
    const declaration = ref === BASE ? OLD : NEW;
    return makeBlob(ref, path, path === EXPORT ? declaration : caller);
  };
}

it("links an unchanged consumer to both values of the export", async () => {
  const sources = makeSources();
  const result = await verifyCallers(comparison, index, sources);
  expect(result).toEqual({
    callers: [
      {
        symbol: "POLL_MS",
        before: { ref: BASE, path: EXPORT, from: 1, to: 1, value: 30000 },
        after: { ref: HEAD, path: EXPORT, from: 1, to: 1, value: 10000 },
        use: { ref: HEAD, path: CALLER, from: 2, to: 2 },
      },
    ],
    gaps: [],
  });
});

it.each([
  ["comment", IMPORT + "\n// use(delay)\nrun('delay');"],
  ["shadow", IMPORT + "\nfunction show(delay: number) { run(delay); }"],
  ["property", IMPORT + "\nrun(settings.delay);"],
  ["type query", IMPORT + "\ntype Poll = typeof delay;"],
  ["different symbol", 'import { OTHER as delay } from "../time"; run(delay);'],
  [
    "different path",
    'import { POLL_MS as delay } from "../other"; run(delay);',
  ],
  [
    "type import",
    'import type { POLL_MS as delay } from "../time"; run(delay);',
  ],
  [
    "type specifier",
    'import { type POLL_MS as delay } from "../time"; run(delay);',
  ],
  ["parser depth", "(".repeat(12000)],
  ["carriage return", IMPORT + "\rrun(delay);"],
  ["Unicode separator", IMPORT + "\u2028run(delay);"],
  ["large blob", " ".repeat(140000) + USE],
])("withholds unverified use for %s", async (_reason, text) => {
  const result = await verifyCallers(comparison, index, makeSources(text));
  expect(result.callers).toEqual([]);
  expect(result.gaps.length).toBeGreaterThan(0);
});

it.each([
  { ref: "c".repeat(40) },
  { blobSha: "e".repeat(40) },
  { text: IMPORT },
  { path: "src/other.ts" },
])(
  "rejects a caller whose old blob disagrees with the pinned head %j",
  async (change) => {
    const sources = makeSources();
    const result = await verifyCallers(comparison, index, async (ref, path) => {
      const blob = await sources(ref, path);
      return ref === BASE && path === CALLER ? { ...blob, ...change } : blob;
    });
    expect(result).toEqual({ callers: [], gaps: ["unverified"] });
  },
);

it.each([
  [CALLER, "src/New.tsx"],
  ["src/Old.tsx", CALLER],
])(
  "excludes either path of a metadata-only rename from %s to %s",
  async (pre, post) => {
    const diff =
      comparison.diff +
      `diff --git a/${pre} b/${post}
similarity index 100%
rename from ${pre}
rename to ${post}
`;
    const sources = makeSources();
    const result = await verifyCallers(
      { ...comparison, diff, expectedFileCount: 2 },
      index,
      sources,
    );
    expect(result).toEqual({ callers: [], gaps: ["unverified"] });
  },
);

it("checks each source once and reports a partial search", async () => {
  const paths = [
    CALLER,
    CALLER,
    "src/x/1.ts",
    "src/x/2.ts",
    "src/x/3.ts",
    "src/x/4.ts",
  ];
  const calls: string[] = [];
  const sources = makeSources();
  const result = await verifyCallers(
    comparison,
    { ...index, paths },
    (ref, path) => {
      calls.push(ref + path);
      return sources(ref, path);
    },
  );
  expect(result.callers).toHaveLength(4);
  expect(result.gaps).toEqual(["truncated"]);
  expect(calls).toHaveLength(10);
  expect(new Set(calls).size).toBe(10);
});

it.each(["../time", "../time.ts", "../time.js"])(
  "resolves a static value in a query option via %s",
  async (modulePath) => {
    const text = `import { POLL_MS } from "${modulePath}";\nuseQuery({refetchInterval: POLL_MS});`;
    const result = await verifyCallers(comparison, index, makeSources(text));
    expect(result.callers[0]?.use).toEqual({
      ref: HEAD,
      path: CALLER,
      from: 2,
      to: 2,
    });
  },
);

it.each([
  [
    IMPORT + '\nimport { other as delay } from "../other";\nrun(delay);',
    "ambiguous",
  ],
  [IMPORT + "\nconst delay = 30000;\nrun(delay);", "ambiguous"],
  ['import { POLL_MS as delay } from "@/time"; run(delay);', "unsupported"],
  [USE + "\nconst = 3;", "unsupported"],
])(
  "distinguishes ambiguous and unsupported references in %s",
  async (text, gap) => {
    const result = await verifyCallers(comparison, index, makeSources(text));
    expect(result).toEqual({ callers: [], gaps: [gap] });
  },
);

it.each([
  { ...index, ref: BASE },
  { ...index, paths: ["../../src/pages/Brief.tsx"] },
  { ...index, paths: ["src/pages/Brief.js"] },
  { ...index, paths: ["src/pages/Brief.d.ts"] },
])(
  "refuses a stale or unsupported source index %j before reading blobs",
  async (candidate) => {
    let reads = 0;
    const result = await verifyCallers(comparison, candidate, async () => {
      reads++;
      return undefined;
    });
    expect(result.callers).toEqual([]);
    expect(result.gaps.length).toBeGreaterThan(0);
    expect(reads).toBe(0);
  },
);

it.each([
  { blobSha: BASE },
  { text: NEW + "\nexport const POLL_MS = 60;" },
  { text: "export const POLL_MS = 50;" },
])("rejects mismatched or ambiguous exports %j", async (change) => {
  const sources = makeSources();
  const result = await verifyCallers(comparison, index, async (ref, path) => {
    const blob = await sources(ref, path);
    return ref === HEAD && path === EXPORT ? { ...blob, ...change } : blob;
  });
  expect(result.callers).toEqual([]);
});

it("starts from the changed export even late in a multi-file patch", async () => {
  const unrelated = ["one.ts", "two.ts", "three.ts"].map(
    (path) => `diff --git a/${path} b/${path}
index 3333333..4444444 100644
--- a/${path}
+++ b/${path}
@@ -1 +1 @@
-run();
+start();
`,
  );
  const diff = unrelated.join("") + comparison.diff;
  const counts = { expectedFileCount: 4, additions: 4, deletions: 4 };
  const input = { ...comparison, ...counts, diff };
  const result = await verifyCallers(input, index, makeSources());
  expect(result.callers[0]?.symbol).toBe("POLL_MS");
});
