import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { COMBINED_PROMPT } from "../../../src/combined/answer";
import {
  readCombinedAnswer,
  type CombinedReadInput,
  type CombinedSource,
} from "../../../src/combined/evidence";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const RESPONSE = `Readers can follow a move.

1. New name
The entry moved.
2. Prior name
Old imports still work.

## Evidence
1 | first | code | new | 8-8
2 | first | code | old | 7-7`;

const PATCH = `diff --git a/old.ts b/new.ts
rename from old.ts
rename to new.ts
--- a/old.ts
+++ b/new.ts
@@ -1,4 +1,4 @@
-export const oldName = 1;
+export const newName = 1;
 keep();
 more();
 last();`;
const FILES: readonly CombinedSource[] = [
  {
    ref: BASE,
    path: "old.ts",
    text: "export const oldName = 1;\nkeep();\nmore();\nlast();\n",
  },
  {
    ref: HEAD,
    path: "new.ts",
    text: "export const newName = 1;\nkeep();\nmore();\nlast();\n",
  },
];

function makeInput(patch = PATCH): CombinedReadInput {
  const rows = patch.split("\n").map((row, index) => `${index + 1} ${row}`);
  const packet = `${COMBINED_PROMPT}\nTitle: Maintenance update\nDescription: Updates the project.\n\n${rows.join("\n")}\n`;
  const packetSha256 = createHash("sha256").update(packet).digest("hex");
  return {
    packet,
    packetSha256,
    base: BASE,
    head: HEAD,
    files: FILES,
    response: RESPONSE,
  };
}

it("pins both names of a rename and keeps the third context line", () => {
  const input = makeInput();
  const response = RESPONSE + "\n1 | related | code | old | 11";
  const result = readCombinedAnswer({ ...input, response });
  expect(result).toMatchObject({
    ok: true,
    value: {
      outcomes: [
        {
          first: {
            path: "new.ts",
            ref: HEAD,
            side: "new",
            startLine: 1,
            endLine: 1,
            hunk: 1,
            lines: ["export const newName = 1;"],
          },
          related: [
            {
              side: "old",
              ref: BASE,
              path: "old.ts",
              startId: 11,
              endId: 11,
              startLine: 4,
              endLine: 4,
              lines: ["last();"],
            },
          ],
          gaps: [],
        },
        {
          first: {
            path: "old.ts",
            ref: BASE,
            side: "old",
            startLine: 1,
            endLine: 1,
            lines: ["export const oldName = 1;"],
          },
          related: [],
          gaps: [],
        },
      ],
    },
  });
});

it("rejects a changed packet, wrong digest or mutable ref", () => {
  const input = makeInput();
  const changes = [
    { packet: input.packet + " " },
    { packetSha256: "bad" },
    { base: "main" },
    { head: "new" },
  ];
  for (const change of changes) {
    expect(readCombinedAnswer({ ...input, ...change })).toEqual({
      ok: false,
      error: "invalid-packet",
    });
  }
});

it.each([
  ["row numbering", "5 +++", "6 +++"],
  ["prompt", "Lead with", "Start with"],
  ["side path", "+++ b/new.ts", "+++ b/other.ts"],
  ["source marker", " last();", "!last();"],
  ["hunk count", "-1,4", "-1,3"],
])(
  "rejects inconsistent %s even with a matching digest",
  (_reason, before, after) => {
    const input = makeInput();
    const packet = input.packet.replace(before, after);
    const packetSha256 = createHash("sha256").update(packet).digest("hex");
    expect(readCombinedAnswer({ ...input, packet, packetSha256 })).toEqual({
      ok: false,
      error: "invalid-packet",
    });
  },
);

it("requires the exact file at the pinned revision without offset guesses", () => {
  const input = makeInput();
  const files = FILES.map((file) => ({ ...file, text: "\n" + file.text }));
  for (const change of [
    { files },
    { head: BASE },
    { base: HEAD },
    { files: [...FILES, ...FILES] },
  ]) {
    expect(readCombinedAnswer({ ...input, ...change }).ok).toBe(false);
  }
});

it.each([
  "1",
  "5",
  "6",
  "7",
  "7-8",
  "9-12",
  "9-10",
  "11-9",
  "8",
  "9-999999999999",
])("withholds a bad or overlapping related range %s", (range) => {
  const response =
    RESPONSE +
    `\n1 | related | code | old | 9\n1 | related | code | new | ${range}`;
  const result = readCombinedAnswer({ ...makeInput(), response });
  expect(result.ok && result.value.outcomes[0]?.gaps).toEqual([
    "invalid-related",
  ]);
  expect(result.ok && result.value.outcomes[0]?.related).toHaveLength(1);
});

it("rejects overlapping first passages without promoting a related row", () => {
  const response =
    RESPONSE.replace("7-7", "8-8").replace("old", "new") +
    "\n2 | related | code | old | 9";
  expect(readCombinedAnswer({ ...makeInput(), response })).toEqual({
    ok: false,
    error: "invalid-first",
  });
});

function makeAdded(
  path: string,
  text: string,
  range: string,
): CombinedReadInput {
  const lines = text.split("\n");
  const patch =
    PATCH +
    `\ndiff --git a/${path} b/${path}
new file mode 100644
--- /dev/null
+++ b/${path}
@@ -0,0 +1,${lines.length} @@
${lines.map((line) => "+" + line).join("\n")}`;
  return {
    ...makeInput(patch),
    files: [...FILES, { ref: HEAD, path, text }],
    response: RESPONSE + `\n1 | related | documentation | new | ${range}`,
  };
}

it.each([
  ["guide.md", "Do not delete.", "17", "documentation"],
  ["src/test/page.tsx", "const el = <a/>;", "17", "test"],
  ["src/tests/file.ts", "/*\n value();\n*/", "18", "comment"],
  ["src/index.ts", "/* text */ go();", "17", "code"],
  ["src/index.ts", "const note = `text\n// next\n`;", "18", "code"],
  ["src/page.e2e.ts", "// check\nrun();", "17-18", "test"],
  ["src/page.test.ts", "/** Important */\nfunction name() {}", "17", "comment"],
  ["page.json", '{"label":"// text"}', "17", "code"],
  ["layout.scss", "// note\n.value { color: red; }", "17", "comment"],
  ["layout.scss", '.value { content: "//text"; }', "17", "code"],
])("classifies %s in the full pinned file", (path, text, range, kind) => {
  const input = makeAdded(path, text, range);
  const result = readCombinedAnswer(input);
  expect(result.ok && result.value.outcomes[0]?.related).toMatchObject([
    { path, hunk: 2, kind },
  ]);
});

it.each([
  ["src/page.ts", "let = ;"],
  ["page.md", " "],
  ["page.ts", " "],
  ["page.ts", "go();"],
  ["layout.scss", "a {"],
  ["page.json", "{"],
  ["log.txt", "Hello."],
])("withholds unsupported %s evidence", (path, text) => {
  const range = text === "go();" ? "16-17" : "17";
  const result = readCombinedAnswer(makeAdded(path, text, range));
  expect(result.ok && result.value.outcomes[0]?.gaps).toEqual([
    "invalid-related",
  ]);
});

const STATEMENTS = Array.from({ length: 13 }, (_, index) => `save(${index});`);

it("splits a first passage at the last complete sibling", () => {
  const input = makeAdded("src/save.test.ts", STATEMENTS.join("\n"), "17-29");
  const response =
    RESPONSE.replace("8-8", "17-29") + "\n1 | related | code | new | 8";
  const result = readCombinedAnswer({ ...input, response });
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    first: {
      startId: 17,
      endId: 28,
      kind: "test",
      startLine: 1,
      endLine: 12,
      lines: STATEMENTS.slice(0, 12),
    },
    related: [
      {
        startId: 29,
        endId: 29,
        startLine: 13,
        endLine: 13,
        kind: "test",
        lines: ["save(12);"],
      },
      { startId: 8 },
    ],
    gaps: [],
  });
});

it("preserves intervening blanks before a multiline sibling", () => {
  const lines = [
    ...STATEMENTS.slice(0, 8),
    "",
    "// keep",
    "save(",
    "  true",
    ");",
  ];
  const result = readCombinedAnswer(
    makeAdded("src/save.ts", lines.join("\n"), "17-29"),
  );
  expect(result.ok && result.value.outcomes[0]?.related).toMatchObject([
    { startId: 17, endId: 24, lines: lines.slice(0, 8) },
    { startId: 25, endId: 29, lines: lines.slice(8) },
  ]);
});

it.each([
  ["single statement", "save(\n" + " true,\n".repeat(11) + ");", "17-29"],
  [
    "different blocks",
    "if (ok) {\n" + STATEMENTS.slice(0, 12).join("\n") + "\n}",
    "17-29",
  ],
  [
    "partial start",
    "save(\ntrue);\n" + STATEMENTS.slice(1).join("\n"),
    "18-30",
  ],
  ["partial end", STATEMENTS.slice(1).join("\n") + "\nsave(\ntrue);", "17-29"],
  ["longer than thirteen", STATEMENTS.join("\n") + "\nend();", "17-30"],
])("withholds the entire range for %s", (_reason, text, range) => {
  const result = readCombinedAnswer(makeAdded("src/save.ts", text, range));
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    related: [],
    gaps: ["invalid-related"],
  });
});

it("never cites a newline marker or bridges the next hunk", () => {
  const patch =
    PATCH + "\n\\ No newline at end of file\n@@ -6 +6 @@\n-final();\n+done();";
  const files = FILES.map((file) => ({
    ...file,
    text: file.text + "\n" + (file.ref === HEAD ? "done();" : "final();"),
  }));
  const response =
    RESPONSE +
    "\n1 | related | code | new | 12\n1 | related | code | old | 11-14\n1 | related | code | new | 15";
  const result = readCombinedAnswer({ ...makeInput(patch), response, files });
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    gaps: ["invalid-related", "invalid-related"],
    related: [{ hunk: 2, startLine: 6, endLine: 6, lines: ["done();"] }],
  });
});

it("keeps required support when a preceding related request repeats it", () => {
  const response = RESPONSE + "\n1 | related | code | old | 7";
  const result = readCombinedAnswer({ ...makeInput(), response });
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    related: [],
    gaps: ["invalid-related"],
  });
});

it("rejects a false absent side or conflicting rename", () => {
  for (const patch of [
    PATCH.replace("--- a/old.ts", "--- /dev/null"),
    PATCH.replace("+++ b/new.ts", "+++ new.ts"),
    PATCH.replace("rename from old.ts", "rename from missing.ts"),
    PATCH.replace("@@ -1,4", "@@ -0,4"),
  ]) {
    expect(readCombinedAnswer(makeInput(patch))).toEqual({
      ok: false,
      error: "invalid-packet",
    });
  }
});

it("bounds the full pinned files before parsing their syntax", () => {
  const files = FILES.map((file) => ({
    ...file,
    text: file.text + " ".repeat(2_000_000),
  }));
  expect(readCombinedAnswer({ ...makeInput(), files }).ok).toBe(false);
});
