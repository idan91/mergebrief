import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { EXPLANATION_PROMPT } from "../../../src/explanation/answer";
import {
  readExplanationAnswer,
  type ExplanationReadInput,
  type ExplanationSource,
} from "../../../src/explanation/evidence";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
interface Rows {
  readonly side: string;
  readonly start: number;
  readonly end: number;
  readonly label?: string;
}

function makeRows(side: string, start: number, end = start): Rows {
  return { side, start, end };
}

const NEW_NAME = makeRows("new", 8);
const OLD_NAME = makeRows("old", 7);

/** A reply with one outcome per `[first, ...related]` list. */
function makeReply(...outcomes: readonly (readonly unknown[])[]): string {
  return JSON.stringify({
    headline: "Readers can follow a move.",
    summary: "Ignored in a new reply.",
    area: "Import paths: the names other files use.",
    why: "The old name was misleading.",
    outcomes: outcomes.map(([first, ...related], index) => ({
      title: `Outcome ${index + 1}`,
      explanation: "The entry moved.",
      how: "The file exports the new name.",
      first,
      related,
    })),
  });
}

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
const FILES: readonly ExplanationSource[] = [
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

const PICTURES = ["asset:old", "asset:new"];

function makeInput(
  patch = PATCH,
  response = makeReply([NEW_NAME], [OLD_NAME]),
): ExplanationReadInput {
  const rows = patch.split("\n").map((row, index) => `${index + 1} ${row}`);
  const packet = `${EXPLANATION_PROMPT}\nTitle: "Follow a move"\nDescription: "Renames a file."\n\n${rows.join("\n")}\n`;
  const packetSha256 = createHash("sha256").update(packet).digest("hex");
  return {
    packet,
    packetSha256,
    base: BASE,
    head: HEAD,
    files: FILES,
    pictures: PICTURES,
    response,
  };
}

it("pins both names of a rename and keeps the third context line", () => {
  const label = { label: "New name" };
  const response = makeReply(
    [{ ...NEW_NAME, ...label }, makeRows("old", 11)],
    [OLD_NAME],
  );
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result).toMatchObject({
    ok: true,
    value: {
      headline: "Readers can follow a move.",
      summary: "",
      area: "Import paths: the names other files use.",
      why: "The old name was misleading.",
      outcomes: [
        {
          id: "1",
          how: "The file exports the new name.",
          first: {
            label: "New name",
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
    expect(readExplanationAnswer({ ...input, ...change })).toEqual({
      ok: false,
      error: "invalid-packet",
    });
  }
});

it.each([
  ["row numbering", "5 +++", "6 +++"],
  ["prompt", "Explain this", "Describe this"],
  ["side path", "+++ b/new.ts", "+++ b/other.ts"],
  ["source marker", " last();", "!last();"],
  ["hunk count", "-1,4", "-1,3"],
])(
  "rejects inconsistent %s even with a matching digest",
  (_reason, before, after) => {
    const input = makeInput();
    const packet = input.packet.replace(before, after);
    const packetSha256 = createHash("sha256").update(packet).digest("hex");
    expect(readExplanationAnswer({ ...input, packet, packetSha256 })).toEqual({
      ok: false,
      error: "invalid-packet",
    });
  },
);

it("requires the exact file at the pinned revision without offset guesses", () => {
  const input = makeInput();
  const files = FILES.map((file) => ({ ...file, text: "\n" + file.text }));
  for (const change of [{ files }, { files: [...FILES, ...FILES] }]) {
    expect(readExplanationAnswer({ ...input, ...change })).toEqual({
      ok: false,
      error: "no-verified-passage",
    });
  }
  for (const [change, title] of [
    [{ head: BASE }, "Outcome 2"],
    [{ base: HEAD }, "Outcome 1"],
  ] as const) {
    const result = readExplanationAnswer({ ...input, ...change });
    expect(result.ok && result.value).toMatchObject({
      omitted: 1,
      outcomes: [{ title }],
    });
  }
});

it.each([
  [1, 1],
  [5, 5],
  [6, 6],
  [7, 7],
  [7, 8],
  [9, 12],
  [9, 10],
  [11, 9],
  [8, 8],
  [9, 999_999_999_999],
])("withholds a bad or overlapping related range %s-%s", (start, end) => {
  const response = makeReply([
    NEW_NAME,
    makeRows("old", 9),
    makeRows("new", start, end),
  ]);
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result.ok && result.value.outcomes[0]?.gaps).toEqual([
    "invalid-related",
  ]);
  expect(result.ok && result.value.outcomes[0]?.related).toHaveLength(1);
});

it("lets two outcomes rest on the same rows", () => {
  const response = makeReply([NEW_NAME], [NEW_NAME]);
  const result = readExplanationAnswer(makeInput(PATCH, response));
  const outcomes = result.ok ? result.value.outcomes : [];
  expect(outcomes.map((outcome) => outcome.first.startId)).toEqual([8, 8]);
});

it.each([
  ["unresolvable", makeRows("new", 1)],
  ["malformed", { side: "right", start: 8, end: 8 }],
])("puts the next valid passage in place of an %s first", (_reason, first) => {
  const response = makeReply([first, makeRows("new", 2), OLD_NAME, NEW_NAME]);
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result.ok && result.value).toMatchObject({
    outcomes: [
      {
        first: { startId: 7 },
        related: [{ startId: 8 }],
        gaps: ["invalid-first", "invalid-related"],
      },
    ],
  });
  expect(result.ok && result.value).not.toHaveProperty("omitted");
});

it("counts the outcomes left out and numbers the rest in order", () => {
  const unverified = makeRows("new", 1);
  const response = makeReply(
    [unverified],
    [NEW_NAME],
    [unverified, unverified],
  );
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result.ok && result.value).toMatchObject({
    omitted: 2,
    outcomes: [{ id: "1", title: "Outcome 2" }],
  });
});

it("fails when no outcome has a verified passage", () => {
  const response = makeReply([makeRows("new", 1)], [makeRows("old", 8)]);
  expect(readExplanationAnswer(makeInput(PATCH, response))).toEqual({
    ok: false,
    error: "no-verified-passage",
  });
});

it("keeps the reason a reply could not be read", () => {
  expect(readExplanationAnswer(makeInput(PATCH, "No answer."))).toEqual({
    ok: false,
    error: "no-json",
  });
});

function makeAdded(
  path: string,
  text: string,
  start: number,
  end = start,
): ExplanationReadInput {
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
    response: makeReply([NEW_NAME, makeRows("new", start, end)]),
  };
}

it.each([
  ["guide.md", "Do not delete.", 17, 17, "documentation"],
  ["src/test/page.tsx", "const el = <a/>;", 17, 17, "test"],
  ["test/page.ts", "run();", 17, 17, "test"],
  ["tests/page.py", "run()", 17, 17, "test"],
  ["e2e/page.ts", "run();", 17, 17, "test"],
  ["src/page.spec.ts", "run();", 17, 17, "test"],
  ["latest/page.ts", "run();", 17, 17, "code"],
  ["src/tests/file.ts", "/*\n value();\n*/", 18, 18, "comment"],
  ["src/index.ts", "/* text */ go();", 17, 17, "code"],
  ["src/index.ts", "/*\n text\n*/ go();", 19, 19, "code"],
  ["src/page.e2e.ts", "// check\nrun();", 17, 18, "test"],
  [
    "src/page.test.ts",
    "/** Important */\nfunction name() {}",
    17,
    17,
    "comment",
  ],
  ["page.json", '{"label":"// text"}', 17, 17, "code"],
  ["layout.scss", "// note\n.value { color: red; }", 17, 17, "comment"],
  ["layout.scss", '.value { content: "//text"; }', 17, 17, "code"],
  ["src/page.ts", "let = ;", 17, 17, "code"],
  ["layout.scss", "a {", 17, 17, "code"],
  ["page.json", "{", 17, 17, "code"],
  ["log.txt", "Hello.", 17, 17, "documentation"],
  [".env.example", "# Off by default.\nPORT=1", 17, 17, "comment"],
  [".env.example", "# Off by default.\nPORT=1", 18, 18, "code"],
  ["app/main.py", "# Check.\nrun(*args)", 17, 18, "code"],
  ["cmd/main.go", "// Check.\nrun()", 17, 17, "comment"],
  ["drizzle/1.sql", "-- Check.\nselect 1;", 17, 17, "comment"],
  ["src/page.mjs", "/*\n value();\n*/", 18, 18, "comment"],
  [".gitignore", "/*.log\ndist/", 17, 18, "code"],
  ["CODEOWNERS", "/*.md @docs\n/src/ @core", 18, 18, "code"],
  ["main.tf", "# Send /* to S3\nrun = 1", 18, 18, "code"],
  ["main.tf", "a = 1 # Send /* to S3\nrun = 1", 18, 18, "code"],
  ["drizzle/1.sql", "-- All /* rows\nselect 1;", 18, 18, "code"],
  ["drizzle/1.sql", "select 1; -- All /* rows\nselect 2;", 18, 18, "code"],
  ["page.html", "<!-- All /* rows -->\n<p></p>", 18, 18, "code"],
  ["main.tf", "/*\n# Send\n*/\nrun = 1", 18, 19, "comment"],
  ["main.glsl", "/*\n * note\n */", 18, 18, "comment"],
  ["main.bicep", "/*\n * note\n */", 18, 19, "comment"],
  ["src/total.ts", "const total = price\n  * rate;", 18, 18, "code"],
  ["src/a.ts", "go(); /* first\n second\n third */", 17, 17, "code"],
  ["src/a.ts", "go(); /* first\n second\n third */", 18, 18, "comment"],
  ["src/a.ts", "go(); /* first\n second\n third */", 19, 19, "comment"],
  ["src/a.ts", "/* one */ /* two\n second */", 17, 18, "comment"],
  ["src/a.ts", "go(); /* one */\nrun();", 18, 18, "code"],
  ["src/a.ts", 'const all = " /* ";\nrun();', 18, 18, "code"],
  ["src/a.ts", "const all = ' /*';\nrun();", 18, 18, "code"],
  ["src/a.ts", "const all = ` /*`;\nrun();", 18, 18, "code"],
  ["src/a.ts", "go(); // see /* here\nrun();", 18, 18, "code"],
  ["src/a.ts", "const end = /[/*]$/;\nrun();", 18, 18, "code"],
  ["src/a.ts", "const globs = [src/**];\nrun();", 18, 18, "code"],
])("classifies %s in the full pinned file", (path, text, start, end, kind) => {
  const input = makeAdded(path, text, start, end);
  const result = readExplanationAnswer(input);
  expect(result.ok && result.value.outcomes[0]?.related).toMatchObject([
    { path, hunk: 2, kind },
  ]);
});

it("reads a deeply nested file in time that grows with its size", () => {
  const depth = 400;
  const nested = `${"async(".repeat(depth)}0${")".repeat(depth)}`;
  const started = performance.now();
  const result = readExplanationAnswer(makeAdded("src/deep.ts", nested, 17));
  expect(performance.now() - started).toBeLessThan(1000);
  expect(result.ok && result.value.outcomes[0]?.related).toMatchObject([
    { path: "src/deep.ts", kind: "code" },
  ]);
});

it.each([
  ["page.md", " "],
  ["page.ts", " "],
  ["page.ts", "go();"],
])("withholds a blank or header row of %s", (path, text) => {
  const start = text === "go();" ? 16 : 17;
  const result = readExplanationAnswer(makeAdded(path, text, start, 17));
  expect(result.ok && result.value.outcomes[0]?.gaps).toEqual([
    "invalid-related",
  ]);
});

const MAX_ROWS = 20;
const STATEMENTS = Array.from({ length: 80 }, (_, index) => `save(${index});`);

it("shows the leading rows of a range longer than a reader is shown", () => {
  const input = makeAdded("src/save.ts", STATEMENTS.join("\n"), 17, 50);
  const result = readExplanationAnswer(input);
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    related: [
      {
        startId: 17,
        endId: 36,
        startLine: 1,
        endLine: MAX_ROWS,
        lines: STATEMENTS.slice(0, MAX_ROWS),
      },
    ],
    gaps: [],
  });
});

it("withholds a range that names most of a file", () => {
  const input = makeAdded("src/save.ts", STATEMENTS.join("\n"), 17, 90);
  const result = readExplanationAnswer(input);
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    related: [],
    gaps: ["invalid-related"],
  });
});

it.each([
  ["new", 8, "export const newName = 1;"],
  ["old", 7, "export const oldName = 1;"],
])(
  "reads only the %s side of a range that crosses both",
  (side, id, content) => {
    const response = makeReply([makeRows(side, 7, 10)]);
    const result = readExplanationAnswer(makeInput(PATCH, response));
    expect(result.ok && result.value.outcomes[0]?.first).toMatchObject({
      startId: id,
      endId: 10,
      startLine: 1,
      endLine: 3,
      lines: [content, "keep();", "more();"],
    });
  },
);

it("never cites a newline marker or bridges the next hunk", () => {
  const patch =
    PATCH + "\n\\ No newline at end of file\n@@ -6 +6 @@\n-final();\n+done();";
  const files = FILES.map((file) => ({
    ...file,
    text: file.text + "\n" + (file.ref === HEAD ? "done();" : "final();"),
  }));
  const response = makeReply([
    NEW_NAME,
    makeRows("new", 12),
    makeRows("old", 11, 14),
    makeRows("new", 15),
  ]);
  const result = readExplanationAnswer({
    ...makeInput(patch, response),
    files,
  });
  expect(result.ok && result.value.outcomes[0]).toMatchObject({
    gaps: ["invalid-related", "invalid-related"],
    related: [{ hunk: 2, startLine: 6, endLine: 6, lines: ["done();"] }],
  });
});

it("rejects a false absent side or conflicting rename", () => {
  for (const patch of [
    PATCH.replace("--- a/old.ts", "--- /dev/null"),
    PATCH.replace("+++ b/new.ts", "+++ new.ts"),
    PATCH.replace("rename from old.ts", "rename from missing.ts"),
    PATCH.replace("@@ -1,4", "@@ -0,4"),
  ]) {
    expect(readExplanationAnswer(makeInput(patch))).toEqual({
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
  expect(readExplanationAnswer({ ...makeInput(), files }).ok).toBe(false);
});

it("names the checked outcome by its final id and verifies smaller changes", () => {
  const missing = makeRows("new", 900);
  const smaller = [
    { title: "Kept call", text: "It still runs.", passage: makeRows("new", 9) },
    { title: "Lost call", text: "No such row.", passage: missing },
  ];
  const reply: object = JSON.parse(makeReply([missing], [NEW_NAME]));
  const response = JSON.stringify({
    ...reply,
    smaller,
    check: { text: "The new name.", outcome: 2 },
  });
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result).toMatchObject({
    ok: true,
    value: {
      check: { text: "The new name.", outcomeId: "1" },
      outcomes: [{ id: "1", title: "Outcome 2" }],
      smaller: [{ title: "Kept call", passage: { lines: ["keep();"] } }],
      omitted: 2,
    },
  });
});

it("keeps the words of a check whose outcome was left out", () => {
  const reply: object = JSON.parse(
    makeReply([makeRows("new", 900)], [NEW_NAME]),
  );
  const check = { text: "The old name.", outcome: 1 };
  const response = JSON.stringify({ ...reply, check });
  const result = readExplanationAnswer(makeInput(PATCH, response));
  expect(result).toMatchObject({
    ok: true,
    value: { check: { text: "The old name." } },
  });
  expect(result.ok && result.value.check).not.toHaveProperty("outcomeId");
});

function readPictures(visual: object) {
  const reply = JSON.parse(makeReply([NEW_NAME]));
  const [outcome] = reply.outcomes;
  const drawn = { kind: "pictures", caption: "The header", ...visual };
  const outcomes = [{ ...outcome, visual: drawn }];
  const response = JSON.stringify({ ...reply, outcomes });
  const result = readExplanationAnswer(makeInput(PATCH, response));
  return result.ok ? result.value.outcomes[0] : undefined;
}

it.each([
  [
    "both",
    { before: 1, after: 2 },
    { before: "asset:old", after: "asset:new" },
  ],
  ["an unlisted earlier one", { before: 3, after: 2 }, { after: "asset:new" }],
  ["the same one twice", { before: 2, after: 2 }, { after: "asset:new" }],
])("names the listed pictures for %s", (_reason, numbers, keys) => {
  expect(readPictures(numbers)?.visual).toEqual({
    kind: "pictures",
    caption: "The header",
    ...keys,
  });
});

it("drops pictures whose changed screen is not listed", () => {
  const outcome = readPictures({ before: 1, after: 3 });
  expect(outcome?.title).toBe("Outcome 1");
  expect(outcome).not.toHaveProperty("visual");
});

it("takes the kind of change from the title over the reply", () => {
  const response = JSON.stringify({
    ...JSON.parse(makeReply([NEW_NAME])),
    type: "feature",
  });
  const input = makeInput(PATCH, response);
  const replied = readExplanationAnswer(input);
  expect(replied.ok && replied.value.type).toBe("feature");
  const named = readExplanationAnswer({ ...input, type: "bug-fix" });
  expect(named.ok && named.value.type).toBe("bug-fix");
});

it("cites rows after a shortened file and names it", () => {
  const header = `diff --git a/snapshot.json b/snapshot.json
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/snapshot.json`;
  const skipped = header.split("\n").length;
  const response = makeReply([makeRows("new", 8 + skipped)]);
  const input = makeInput(`${header}\n${PATCH}`, response);

  const result = readExplanationAnswer({
    ...input,
    shortened: ["snapshot.json"],
  });

  expect(result.ok && result.value).toMatchObject({
    shortened: ["snapshot.json"],
    outcomes: [{ first: { path: "new.ts", startLine: 1 } }],
  });
});

const renamed = { title: "Move", summary: "", files: ["new.ts"] };
const other = { title: "Other", summary: "", files: ["other.ts"] };
const shared = { title: "Second move", summary: "", files: ["new.ts"] };
const groups = [other, renamed, shared];
const covers = { groups, files: ["new.ts", "other.ts"] };

it("credits only verified points by their original entry after a rename", () => {
  const response = JSON.stringify({
    headline: "Move",
    outcomes: [
      {
        title: "Dropped",
        explanation: "No row.",
        entry: 1,
        first: makeRows("new", 40),
      },
      { title: "Move", explanation: "Renamed.", entry: 2, first: OLD_NAME },
    ],
    smaller: [
      {
        title: "Also moved",
        text: "Renamed too.",
        entry: 3,
        passage: NEW_NAME,
      },
    ],
  });
  const result = readExplanationAnswer({
    ...makeInput(PATCH, response),
    covers,
  });
  expect(result).toMatchObject({
    ok: true,
    explained: { groups: [renamed, shared] },
  });
  expect(result.ok && result.value.smaller?.[0]).not.toHaveProperty("entry");
});

it("withholds credit for ambiguous, mismatched and unlisted entries", () => {
  const response = JSON.stringify({
    headline: "Move",
    outcomes: [
      { title: "Ambiguous", explanation: "No entry.", first: NEW_NAME },
      {
        title: "Other",
        explanation: "Different file.",
        entry: 1,
        first: NEW_NAME,
      },
      {
        title: "Unlisted",
        explanation: "Not shown.",
        entry: 4,
        first: NEW_NAME,
      },
    ],
    smaller: [
      {
        title: "Dropped",
        text: "Missing.",
        entry: 2,
        passage: makeRows("new", 40),
      },
    ],
  });
  const result = readExplanationAnswer({
    ...makeInput(PATCH, response),
    covers: { ...covers, listed: 3, groups: [...groups, { ...shared }] },
  });
  expect(result).toMatchObject({ ok: true, explained: { groups: [] } });
});

it("credits an unnumbered smaller change when only one group owns its path", () => {
  const response = JSON.stringify({
    headline: "Move",
    outcomes: [
      {
        title: "Move",
        explanation: "Different entry.",
        entry: 1,
        first: NEW_NAME,
      },
    ],
    smaller: [{ title: "Moved", text: "Moved too.", passage: OLD_NAME }],
  });
  const result = readExplanationAnswer({
    ...makeInput(PATCH, response),
    covers: { ...covers, groups: [other, renamed] },
  });
  expect(result).toMatchObject({ ok: true, explained: { groups: [renamed] } });
});

it("checks file ownership beyond the current part", () => {
  const input = makeInput(PATCH, makeReply([NEW_NAME]));
  const coverage = {
    ...covers,
    groups: [renamed],
    sharedPaths: new Set(["new.ts"]),
  };
  expect(readExplanationAnswer({ ...input, covers: coverage })).toMatchObject({
    ok: true,
    explained: { groups: [] },
  });
});

it.each([{ entry: true }, { entry: [1] }, { entry: "1.0" }])(
  "rejects a malformed group reference %#",
  ({ entry }) => {
    const response = JSON.stringify({
      headline: "Move",
      outcomes: [
        { title: "Move", explanation: "Rename.", first: NEW_NAME, entry },
      ],
      smaller: [
        { title: "Rename", text: "New name.", passage: NEW_NAME, entry },
      ],
    });
    const input = makeInput(PATCH, response);
    expect(
      readExplanationAnswer({
        ...input,
        covers: { ...covers, groups: [renamed, shared] },
      }),
    ).toMatchObject({ ok: true, explained: { groups: [] } });
  },
);
