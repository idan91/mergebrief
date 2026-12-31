import { describe, it, expect } from "vitest";
import { buildFastForwardSpan } from "../../src/diff/pr-span";
import { fitRevisionEffects } from "../../src/generation/revision-evidence";
import { splitDiffByFile } from "../../src/diff/file-diff";

const PATCH = `diff --git a/old.ts b/new.ts
rename from old.ts
rename to new.ts
--- a/old.ts
+++ b/new.ts
@@ -1,3 +1,3 @@
 const ready = true;
-const delay = 10;
+const delay = 30;
 const inbox = 10;`;
const RANGE = [{ start: 2, end: 2 }];
const CHUNK = {
  id: "change",
  file: "new.ts",
  addedRanges: RANGE,
  removedRanges: RANGE,
};
const INPUT = {
  unpairableFiles: [],
  files: splitDiffByFile(PATCH),
  original: [CHUNK],
  surviving: [CHUNK],
  lead: "Pages refresh less often.",
};
const OLD = {
  chunkId: "change",
  side: "old",
  line: 2,
  quote: "const delay = 10;",
};
const NEW = {
  chunkId: "change",
  side: "new",
  line: 2,
  quote: "const delay = 30;",
};
const ROW = { condition: "Delay", before: "10", after: "30" };

const REPLACEMENT = `diff --git a/timer.ts b/timer.ts
--- a/timer.ts
+++ b/timer.ts
@@ -10,4 +10,4 @@
-const delay = 10;
-const interval = delay;
-start(interval);
-refresh();
+const delay = 30;
+const interval = delay * 1000;
+start(interval, retry);
+refresh(delay);`;
const BLOCK = [{ start: 10, end: 13 }];
const TIMER = {
  ...CHUNK,
  file: "timer.ts",
  addedRanges: BLOCK,
  removedRanges: BLOCK,
};
const TIMER_INPUT = {
  ...INPUT,
  files: splitDiffByFile(REPLACEMENT),
  original: [TIMER],
  surviving: [TIMER],
};

describe("revision evidence", () => {
  it.each([
    ["/** Allow time in the queue. */", true],
    ["// Allow time in the queue.", true],
    ["// Wait for a slot.\n+// Then allow time to run.", true],
    ["/* unfinished", false],
    ["/* note */ start(); /* more */", false],
    ["const delay = 20;", false],
  ] as const)("checks prose separately across %s", (insert, supported) => {
    const line = NEW.line + insert.split("\n").length;
    const patch = PATCH.replace("+1,3", "+1," + (line + 1)).replace(
      "+const delay",
      `+${insert}\n+const delay`,
    );
    const chunk = { ...CHUNK, addedRanges: [{ start: 2, end: line }] };
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      original: [chunk],
      surviving: [chunk],
      proposals: [{ support: [OLD, { ...NEW, line }], rows: [ROW] }],
    });
    expect(result.lead).toBe(supported ? INPUT.lead : "");
    expect(result.effects?.[0]?.support.length).toBe(supported ? 2 : undefined);
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("does not relocate a synthetic display quote onto hidden source text", () => {
    const patch = REPLACEMENT.replace("30;", "3\u200B0;");
    const ref = { ...NEW, line: 11, quote: "const delay = 3[U+200B]0;" };
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support: [ref] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("does not recover an old line from a different rename source", () => {
    const other = REPLACEMENT.replaceAll("a/timer.ts", "a/other.ts");
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      endpoints: splitDiffByFile(other),
      proposals: [{ support: [{ ...OLD, line: 11 }] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("refuses an ambiguous recovered coordinate even if the quote is unique", () => {
    const patch = REPLACEMENT + "\n@@ -10 +10 @@\n-before\n+different";
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support: [{ ...NEW, line: 11 }] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("requires a unique quote only when relocating a citation", () => {
    const patch = REPLACEMENT.replace("+refresh(delay);", "+" + NEW.quote);
    const files = splitDiffByFile(patch);
    const exact = fitRevisionEffects({
      ...TIMER_INPUT,
      files,
      proposals: [{ support: [{ ...NEW, line: 10 }] }],
    });
    expect(exact.effects?.[0]?.support[0]?.line).toBe(10);
    const displaced = fitRevisionEffects({
      ...TIMER_INPUT,
      files,
      proposals: [{ support: [{ ...NEW, line: 11 }] }],
    });
    expect(displaced.effects).toBeUndefined();
  });
  it.each([
    { line: 13 },
    { line: 9 },
    { side: "old" },
    { quote: "delay = 30;" },
    { quote: "const  delay = 30;" },
  ])("rejects out-of-scope or approximate matches %#", (change) => {
    const ref = { ...NEW, line: 11, ...change };
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      proposals: [{ support: [ref] }],
    });
    expect(result.lead).toBe("");
    expect(result.effects).toBeUndefined();
  });
  const clipped = { ...TIMER, addedRanges: [{ start: 11, end: 13 }] };
  const moved = REPLACEMENT.replace("+const delay = 30;", "+other();").replace(
    "+refresh(delay);",
    "+" + NEW.quote,
  );
  it.each([
    { original: [clipped] },
    { surviving: [clipped] },
    { unpairableFiles: ["timer.ts"] },
    { endpoints: [] },
    { endpoints: splitDiffByFile(moved) },
    { endpoints: splitDiffByFile(REPLACEMENT.replace("30;", "60;")) },
  ])("refuses a quote outside either chunk or endpoint %#", (overrides) => {
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      ...overrides,
      proposals: [{ support: [{ ...NEW, line: 11 }] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("does not cross a hunk boundary to recover a nearby line", () => {
    const patch = REPLACEMENT.replace("-10,4 +10,4", "-10,4 +10,1").replace(
      "+const interval = delay * 1000;",
      "@@ -15,0 +12,2 @@",
    );
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support: [{ ...NEW, line: 12 }] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("stores the corrected line for a unique quote within two changed lines", () => {
    const support = [
      { ...OLD, line: 12 },
      { ...NEW, line: 11 },
      { ...NEW, line: 11, quote: "refresh(delay);" },
    ];
    const result = fitRevisionEffects({
      ...TIMER_INPUT,
      proposals: [{ support }],
    });
    expect(result.effects).toEqual([
      {
        support: [
          { chunkId: "change", side: "old", line: 10 },
          { chunkId: "change", side: "new", line: 10 },
          { chunkId: "change", side: "new", line: 13 },
        ],
      },
    ]);
  });
  it.each([
    ["example.md", "new.ts"],
    ["old.ts", "example.md"],
    ["old.d.ts", "new.ts"],
    ["old.ts", "new.d.ts"],
  ])("keeps prose without a runtime table from %s to %s", (source, file) => {
    const patch = PATCH.replaceAll("old.ts", source).replaceAll("new.ts", file);
    const chunk = { ...CHUNK, file };
    const span = buildFastForwardSpan({
      betweenHeadsDiff: patch,
      newPrDiff: patch,
    });
    const result = fitRevisionEffects({
      ...INPUT,
      original: [chunk],
      surviving: [chunk],
      unpairableFiles: span.evidenceExclusions ?? span.unpairableFiles,
      files: splitDiffByFile(span.filteredDiff),
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.effects?.[0]?.support).toHaveLength(2);
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("keeps an exact fast-forward rename without remapping ranges", () => {
    const span = buildFastForwardSpan({
      betweenHeadsDiff: PATCH,
      newPrDiff: PATCH,
    });
    expect(span.unpairableFiles).toEqual(["new.ts"]);
    const result = fitRevisionEffects({
      ...INPUT,
      unpairableFiles: span.evidenceExclusions ?? span.unpairableFiles,
      files: splitDiffByFile(span.filteredDiff),
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.effects?.[0]?.rows).toEqual([ROW]);
  });
  it.each([
    'test("delay changes to 30", check);',
    '// {"chunkId":"change","line":2,"quote":"const delay = 30;"}',
  ])("does not take a value from source prose %#", (quote) => {
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(PATCH.replace(NEW.quote, quote)),
      proposals: [{ support: [OLD, { ...NEW, quote }], rows: [ROW] }],
    });
    expect(result.effects).toBeUndefined();
    expect(result.lead).not.toBe(INPUT.lead);
  });
  it("reads a cited patch once per fit even with two sides and a row", () => {
    let reads = 0;
    const file = {
      file: CHUNK.file,
      get patch() {
        reads += 1;
        return PATCH;
      },
    };
    const result = fitRevisionEffects({
      ...INPUT,
      files: [file],
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.effects?.[0]?.rows).toEqual([ROW]);
    expect(reads).toBe(1);
  });

  it("binds both sides of a rename and removes source text", () => {
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.effects).toEqual([
      {
        support: [
          { chunkId: "change", side: "old", line: 2 },
          { chunkId: "change", side: "new", line: 2 },
        ],
        rows: [ROW],
      },
    ]);
  });
  it.each([{ unpairableFiles: undefined }, { unpairableFiles: ["new.ts"] }])(
    "ignores unverified previous values %#",
    ({ unpairableFiles }) => {
      const result = fitRevisionEffects({
        ...INPUT,
        unpairableFiles,
        proposals: [{ support: [OLD, NEW], rows: [ROW] }],
      });
      expect(result.effects).toBeUndefined();
    },
  );
  it("keeps invalid secondary values out of promoted prose", () => {
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [
        { support: [{ ...OLD, line: 8 }] },
        {
          text: "Delay was 1.",
          support: [OLD, NEW],
          rows: [{ ...ROW, before: "1" }],
        },
        { text: "New delay is 30.", support: [NEW] },
      ],
    });
    expect(result.lead).toBe("New delay is 30.");
  });
  it("allows evidence on the removed side alone", () => {
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [{ support: [OLD] }],
    });
    expect(result.lead).toBe(INPUT.lead);
    expect(result.effects?.[0]?.support[0]?.side).toBe("old");
  });
  it.each([
    { quote: "const delay = 300;" },
    { line: 3, quote: "const inbox = 10;" },
    { side: "old" },
    { chunkId: "unknown" },
    { line: 0 },
    { file: "other.ts" },
  ])("rejects a fabricated reference %#", (bad) => {
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [{ support: [{ ...NEW, ...bad }] }],
    });
    expect(result.effects).toBeUndefined();
    expect(result.lead).not.toBe(INPUT.lead);
  });
  it.each([
    { original: [{ ...CHUNK, addedRanges: [] }] },
    { original: [{ ...CHUNK, file: "old.ts" }] },
    { surviving: [] },
    { surviving: [CHUNK, CHUNK] },
    { surviving: [{ ...CHUNK, addedRanges: [] }] },
    { files: splitDiffByFile(PATCH + "\n" + PATCH) },
  ])("refuses snapped, ambiguous or discarded support %#", (overrides) => {
    const result = fitRevisionEffects({
      ...INPUT,
      ...overrides,
      proposals: [{ support: [NEW] }],
    });
    expect(result.effects).toBeUndefined();
  });
  it("promotes independent evidence after rejecting the lead", () => {
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [
        { support: [{ ...OLD, line: 9 }] },
        { text: "Another change.", support: [NEW] },
      ],
    });
    expect(result.lead).toBe("Another change.");
    expect(result.effects?.[0]?.text).toBeUndefined();
  });
  it.each([
    ['const delay = "10,000";', 'const delay = "30,000";'],
    ['const delay = "10:00";', 'const delay = "30:00";'],
    ["const delay = 10/2;", "const delay = 30/2;"],
    ["const delay = -10;", NEW.quote],
    [OLD.quote, "const delay = -30;"],
    [
      "const bounds = { min: 10, max: 20 };",
      "const bounds = { min: 10, max: 30 };",
    ],
    ["const min = 10;", "const max = 30;"],
    ["const delay = 10e2;", "const delay = 30e2;"],
  ])("rejects a misleading value pair in %s", (before, after) => {
    const patch = PATCH.replace(OLD.quote, before).replace(NEW.quote, after);
    const support = [
      { ...OLD, quote: before },
      { ...NEW, quote: after },
    ];
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support, rows: [ROW] }],
    });
    expect(result.effects).toBeUndefined();
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it.each([
    ["60_000", "30_000", ";", "const inbox = 10;", true],
    ["10", "30", "", "  * 1000;", false],
  ] as const)(
    "checks a complete replacement of %s with %s",
    (before, after, end, next, valid) => {
      const old = { ...OLD, quote: "const delay = " + before + end };
      const current = { ...NEW, quote: "const delay = " + after + end };
      const patch = PATCH.replace(OLD.quote, old.quote)
        .replace(NEW.quote, current.quote)
        .replace("const inbox = 10;", next);
      const row = { ...ROW, before, after };
      const result = fitRevisionEffects({
        ...INPUT,
        files: splitDiffByFile(patch),
        proposals: [{ support: [old, current], rows: [row] }],
      });
      expect(result.effects?.[0]?.rows).toEqual(valid ? [row] : undefined);
    },
  );
  it.each([
    ["/*", "*/"],
    ["const example = `", "`;"],
    ['const example = "\\', '";'],
  ])("omits comparisons inside %s", (start, end) => {
    const patch = PATCH.replace("const ready = true;", start).replace(
      "const inbox = 10;",
      end,
    );
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("keeps cited prose without a table for a missing prefix", () => {
    const patch = PATCH.replace(
      "@@ -1,3 +1,3 @@\n const ready = true;",
      "@@ -2,2 +2,2 @@",
    );
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support: [OLD, NEW], rows: [ROW] }],
    });
    expect(result.lead).toBe(INPUT.lead);
    expect(result.effects?.[0]?.support).toHaveLength(2);
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("rejects the fallback arm of a conditional expression", () => {
    const before = "delay : 10;";
    const after = "delay : 30;";
    const patch = PATCH.replace(
      "const ready = true;",
      "const active = custom ?",
    )
      .replace(OLD.quote, before)
      .replace(NEW.quote, after);
    const support = [
      { ...OLD, quote: before },
      { ...NEW, quote: after },
    ];
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support, rows: [ROW] }],
    });
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("allows only one label backed by the assigned name", () => {
    const rows = [ROW, { ...ROW, condition: "Inbox" }];
    const result = fitRevisionEffects({
      ...INPUT,
      proposals: [
        { support: [OLD, NEW], rows },
        { text: "Related.", support: [OLD, NEW], rows: [ROW] },
      ],
    });
    expect(result.lead).toBe("Related.");
    expect(result.effects?.[0]?.rows).toEqual([ROW]);
    expect(result.effects?.[1]?.rows).toBeUndefined();
  });
  it.each([
    ["const delay=10;", "const   delay = 30 ;", true],
    ["delay = 10;", "delay = 30;", true],
    ["const delay = 10;", "let delay = 30;", false],
    ["export const delay = 10;", "export   const delay=30;", true],
    ["const delay = 10;", "const delay = 30,", false],
  ] as const)(
    "compares assignments from %s to %s",
    (before, after, eligible) => {
      const files = splitDiffByFile(
        PATCH.replace(OLD.quote, before).replace(NEW.quote, after),
      );
      const support = [
        { ...OLD, quote: before },
        { ...NEW, quote: after },
      ];
      const result = fitRevisionEffects({
        ...INPUT,
        files,
        proposals: [{ support, rows: [ROW] }],
      });
      expect(result.effects?.[0]?.rows).toEqual(eligible ? [ROW] : undefined);
    },
  );
  it("keeps escaped citations only without synthetic values", () => {
    const patch = PATCH.replace("10;", '"1\u200B0";').replace("30;", '"30";');
    const before = '"1[U+200B]0"';
    const after = '"30"';
    const support = [
      { ...OLD, quote: "const delay = " + before + ";" },
      { ...NEW, quote: "const delay = " + after + ";" },
    ];
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support, rows: [{ ...ROW, before, after }] }],
    });
    expect(result.effects).toBeUndefined();
    const citation = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      proposals: [{ support }],
    });
    expect(citation.effects).toHaveLength(1);
  });
  it("rejects pairing different entries in a repeated block", () => {
    const patch = PATCH.replace(
      "-const delay = 10;\n+const delay = 30;",
      "-delay = 20;\n-delay = 10;\n+delay = 30;\n+delay = 15;",
    ).replace("-1,3 +1,3", "-1,4 +1,4");
    const chunk = {
      ...CHUNK,
      addedRanges: [{ start: 2, end: 3 }],
      removedRanges: [{ start: 2, end: 3 }],
    };
    const support = [
      { ...OLD, line: 3, quote: "delay = 10;" },
      { ...NEW, line: 2, quote: "delay = 30;" },
    ];
    const result = fitRevisionEffects({
      ...INPUT,
      files: splitDiffByFile(patch),
      original: [chunk],
      surviving: [chunk],
      proposals: [{ support, rows: [ROW] }],
    });
    expect(result.effects).toBeUndefined();
    expect(result.effects?.[0]?.rows).toBeUndefined();
  });
  it("drops reversed or substring values", () => {
    for (const before of ["30", "1"]) {
      const result = fitRevisionEffects({
        ...INPUT,
        lead: "Delay was " + before,
        proposals: [{ support: [OLD, NEW], rows: [{ ...ROW, before }] }],
      });
      expect(result.lead).toBe("");
    }
  });
  it("keeps the consequence when verified literals exceed the display limit", () => {
    const before = JSON.stringify("a".repeat(81));
    const after = JSON.stringify("b".repeat(81));
    const old = { ...OLD, quote: "const delay = " + before + ";" };
    const current = { ...NEW, quote: "const delay = " + after + ";" };
    const files = splitDiffByFile(
      PATCH.replace(OLD.quote, old.quote).replace(NEW.quote, current.quote),
    );
    const result = fitRevisionEffects({
      ...INPUT,
      files,
      proposals: [
        { support: [old, current], rows: [{ ...ROW, before, after }] },
      ],
    });
    expect(result.lead).toBe(INPUT.lead);
    expect(result.effects?.[0]?.support).toHaveLength(2);
    expect(result.effects?.[0]).not.toHaveProperty("rows");
  });
  it("keeps a plain lead without optional details", () => {
    expect(fitRevisionEffects({ ...INPUT, proposals: [] }).lead).toBe(
      INPUT.lead,
    );
  });
});

it("requires a supplied direct caller and both declaration lines", () => {
  const caller = {
    file: "page.js",
    line: 2,
    importLine: 1,
    source: "new.ts",
    oldLine: 2,
    newLine: 2,
    name: "PERIOD",
    binding: "delay",
  };
  const proposals = [{ caller: 1, support: [OLD, NEW] }];
  const matched = fitRevisionEffects({
    ...INPUT,
    proposals,
    callers: [caller],
  });
  expect(matched.effects?.[0]?.related).toEqual({
    file: caller.file,
    line: 2,
    importLine: 1,
  });
  expect(
    fitRevisionEffects({ ...INPUT, proposals, callers: [] }).lead,
  ).not.toBe(INPUT.lead);
  expect(
    fitRevisionEffects({
      ...INPUT,
      proposals,
      callers: [{ ...caller, newLine: 3 }],
    }).lead,
  ).not.toBe(INPUT.lead);
});
