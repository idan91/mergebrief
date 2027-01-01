import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  EXPLANATION_FILTER,
  EXPLANATION_FILTER_SHA256,
  EXPLANATION_LIMITS,
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
  askForTitle,
  missesTitle,
  parseExplanationAnswer,
} from "../../../src/explanation/answer";
import { JOIN_PROMPT, JOIN_PROMPT_SHA256 } from "../../../src/explanation/join";

it("keeps the deployed split prompt reusable", () => {
  expect(digest(JOIN_PROMPT)).toBe(JOIN_PROMPT_SHA256);
  expect(JOIN_PROMPT_SHA256).toBe(
    "db5048b639942aa942c374b8901743d9231ff93b5e606d3b69df1bb90c3e6ff3",
  );
});

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

it("pins the prompt bytes and the reader version", () => {
  expect(digest(EXPLANATION_PROMPT)).toBe(EXPLANATION_PROMPT_SHA256);
  expect(digest(EXPLANATION_FILTER)).toBe(EXPLANATION_FILTER_SHA256);
  expect(EXPLANATION_PROMPT_SHA256).toBe(
    "3d205aad1cb7ea8b5edb4a265948c144af84a704e68ff1042bd1b7bfc533daff",
  );
  expect(EXPLANATION_FILTER_SHA256).toBe(
    "4a2dd21040966f37e3a0bf5bc669b99b2c0a0a1ebfd52254a3b513d39f5c28ff",
  );
});

const FIRST = { kind: "code", side: "new", start: 8, end: 9 };
const OUTCOME = {
  title: "Saved position",
  explanation: "Reopening restores the line.",
  first: FIRST,
};
const REPLY = {
  headline: "Readers keep their place.",
  area: "Guides: the pages that explain each tool.",
  why: "Readers lost their place after a break.",
  outcomes: [OUTCOME],
};

function parse(reply: unknown) {
  return parseExplanationAnswer(JSON.stringify(reply));
}

/** The first outcome of a reply whose only outcome carries `change`. */
function parseOutcome(change: object) {
  const result = parse({ ...REPLY, outcomes: [{ ...OUTCOME, ...change }] });
  return result.ok ? result.value.outcomes[0] : undefined;
}

function parseVisual(visual: unknown) {
  return parseOutcome({ visual })?.visual;
}

it("reads the opening, outcomes and requested rows", () => {
  const related = [
    { kind: "documentation", side: "old", start: "12", end: 12 },
    { side: "new", start: 6, end: 6, label: "Cookie check" },
  ];
  const second = { ...OUTCOME, title: "Missing files open the list" };
  const outcomes = [{ ...OUTCOME, related }, second];
  expect(parse({ ...REPLY, outcomes })).toEqual({
    ok: true,
    value: {
      headline: "Readers keep their place.",
      area: "Guides: the pages that explain each tool.",
      why: "Readers lost their place after a break.",
      outcomes: [
        {
          title: "Saved position",
          explanation: "Reopening restores the line.",
          first: { side: "new", startId: 8, endId: 9 },
          related: [
            { side: "old", startId: 12, endId: 12 },
            { side: "new", startId: 6, endId: 6, label: "Cookie check" },
          ],
        },
        {
          title: "Missing files open the list",
          explanation: "Reopening restores the line.",
          first: { side: "new", startId: 8, endId: 9 },
          related: [],
        },
      ],
      smaller: [],
    },
  });
});

function parseReply(change: object) {
  const result = parse({ ...REPLY, ...change });
  return result.ok ? result.value : undefined;
}

it("reads the type of change and drops an unknown one", () => {
  expect(parseReply({ type: "bug-fix" })?.type).toBe("bug-fix");
  expect(parseReply({ type: "hotfix" })).not.toHaveProperty("type");
});

it("ties the check to its outcome by the reply's own count", () => {
  const wanted = { ...OUTCOME, title: "Position expires" };
  const outcomes = [{ title: "No explanation" }, OUTCOME, wanted];
  const check = { text: "The limit of 30 days.", outcome: 3 };
  const answer = parseReply({ outcomes, check });
  expect(answer?.outcomes).toHaveLength(2);
  expect(answer?.check?.outcome).toBe(answer?.outcomes[1]);
});

it.each([1, 9, "first"])(
  "keeps the words of a check that points at a missing outcome, %s",
  (outcome) => {
    const outcomes = [{ title: "No explanation" }, OUTCOME];
    const check = { text: "Limits", outcome };
    expect(parseReply({ outcomes, check })?.check).toEqual({ text: "Limits" });
  },
);

it("keeps the usable terms and smaller changes", () => {
  const terms = [
    { term: "**Guide**", meaning: "A how-to page." },
    { term: "Tool" },
  ];
  const smaller = [
    { title: "Shorter names", text: "Labels fit.", passage: FIRST },
    { title: "No sentence", passage: FIRST },
    { title: "No code", text: "Cited badly.", passage: { side: "left" } },
  ];
  const answer = parseReply({ terms, smaller });
  expect(answer?.terms).toEqual([{ term: "Guide", meaning: "A how-to page." }]);
  expect(answer?.smaller).toEqual([
    {
      title: "Shorter names",
      text: "Labels fit.",
      passage: { side: "new", startId: 8, endId: 9 },
    },
    { title: "No code", text: "Cited badly.", passage: undefined },
  ]);
});

describe("the flow", () => {
  const caption = "How a page opens";

  it("keeps paths, marks and branches as sent", () => {
    const start = { label: "Start at the top" };
    const branch = { when: "None saved", steps: [start] };
    const found = { label: "Find the line", change: "added", branch };
    const open = { label: "Open the page", detail: "From a link" };
    const paths = [
      { name: "Before", steps: [open, start] },
      { steps: [open, found] },
    ];
    const flow = { caption, paths };
    expect(parseReply({ flow })?.flow).toEqual(flow);
  });

  it("drops an unknown mark and an empty detail", () => {
    const open = { label: "Open", detail: "", change: "moved" };
    const flow = { caption, paths: [{ steps: [open, { label: "Read" }] }] };
    expect(parseReply({ flow })?.flow?.paths).toEqual([
      { steps: [{ label: "Open" }, { label: "Read" }] },
    ]);
  });

  it.each([
    ["a path of one step", [{ label: "Open" }]],
    ["a step without a name", [{ label: "Open" }, { detail: "Nameless" }]],
    [
      "a branch that leads nowhere",
      [
        { label: "Open", branch: { when: "Closed", steps: [] } },
        { label: "Read" },
      ],
    ],
  ])("drops the whole flow for %s", (_name, steps) => {
    const flow = { caption, paths: [{ steps }] };
    expect(parseReply({ flow })).not.toHaveProperty("flow");
  });
});

it.each([
  ["a fence", (json: string) => "```json\n" + json + "\n```"],
  ["stray prose", (json: string) => `I read {the patch}.\n${json}\nDone.`],
])("reads a reply wrapped in %s", (_reason, wrap) => {
  const reply = wrap(JSON.stringify(REPLY));
  expect(parseExplanationAnswer(reply)).toEqual(parse(REPLY));
});

it.each([
  ["prose", "Readers keep their place.", "no-json"],
  ["a cut-off object", JSON.stringify(REPLY).slice(0, -2), "no-json"],
  ["an unrelated object", '{"error":"refused"}', "no-json"],
  ["no headline", JSON.stringify({ ...REPLY, headline: " " }), "no-headline"],
  [
    "no outcomes",
    JSON.stringify({ ...REPLY, outcomes: undefined }),
    "no-outcomes",
  ],
  [
    "only unusable outcomes",
    JSON.stringify({ ...REPLY, outcomes: [{ title: "Only a title" }, 4] }),
    "no-outcomes",
  ],
  ["too long a reply", " ".repeat(65_537), "reply-too-long"],
])("names the reason %s fails", (_reason, reply, error) => {
  expect(parseExplanationAnswer(reply)).toEqual({ ok: false, error });
});

it("reads a reply that closes one bracket too many", () => {
  const outcome = {
    title: "Tokens keep working",
    explanation: "A `}]}` in text stays.",
    first: { side: "new", start: 1, end: 2 },
  };
  const reply = JSON.stringify({
    headline: "One action ends every session.",
    summary: "",
    outcomes: [outcome, outcome],
  });
  const broken = reply.replace("}},{", "}}},{");
  expect(broken).not.toBe(reply);
  expect(parseExplanationAnswer(broken)).toEqual(parseExplanationAnswer(reply));
  expect(parseExplanationAnswer(broken).ok).toBe(true);
});

it.each([
  ["left out", undefined],
  ["blank", " "],
  ["the wrong type", { text: "Guides" }],
])("drops the area, reason and how when they are %s", (_reason, value) => {
  const outcomes = [{ ...OUTCOME, how: value }];
  const result = parse({ ...REPLY, area: value, why: value, outcomes });
  expect(result).toEqual({
    ok: true,
    value: {
      headline: "Readers keep their place.",
      outcomes: [
        {
          title: "Saved position",
          explanation: "Reopening restores the line.",
          first: { side: "new", startId: 8, endId: 9 },
          related: [],
        },
      ],
      smaller: [],
    },
  });
});

it("shortens a long how to one line of plain text", () => {
  const how = `**The page** reads\n${"the saved line ".repeat(40)}`;
  const outcome = parseOutcome({ how });
  expect(outcome?.how).toMatch(/^The page reads the saved line .*…$/);
  expect(outcome?.how?.length).toBeLessThanOrEqual(EXPLANATION_LIMITS.SENTENCE);
});

it("keeps the usable outcomes and ignores any past the fourth", () => {
  const titles = ["One", "Two", "Three", "Four", "Five"];
  const outcomes = titles.map((title) => ({ ...OUTCOME, title }));
  const result = parse({ ...REPLY, outcomes: [{ title: "Bad" }, ...outcomes] });
  expect(result.ok && result.value.outcomes.map((item) => item.title)).toEqual([
    "One",
    "Two",
    "Three",
    "Four",
  ]);
});

it("keeps an outcome whose passages are malformed for the packet check", () => {
  const related = [FIRST, "8-9", { ...FIRST, side: "right" }];
  const outcome = parseOutcome({ first: { start: 8 }, related });
  expect(outcome?.first).toBeUndefined();
  expect(outcome?.related).toEqual([
    { side: "new", startId: 8, endId: 9 },
    undefined,
    undefined,
  ]);
});

describe("text cleaning", () => {
  it.each([
    [
      "control and bidi characters",
      "Read\u0000ers\u202e win\u001b[2J",
      "Readers win[2J",
    ],
    [
      "line separators",
      "Readers\u2028keep\n\ttheir  place",
      "Readers keep their place",
    ],
    ["invisible characters", "is\u200dAd\u{e0041}min", "isAdmin"],
    [
      "a link",
      "See [the guide](https://example.com/a) now",
      "See the guide now",
    ],
    ["an image", "![Chart](data:image/png;base64,AA) shown", "Chart shown"],
    ["a hidden link", "[a]\u200b(https://example.com)", "a"],
    ["half a surrogate pair", "Readers \ud83d win", "Readers \ufffd win"],
  ])("cleans %s", (_reason, headline, expected) => {
    const result = parse({ ...REPLY, headline });
    expect(result.ok && result.value.headline).toBe(expected);
  });

  it("leaves code, bare addresses and markup as plain text", () => {
    const explanation =
      "`handlers[name](event)` still reads data: and <b>https://a.example</b>.";
    expect(parseOutcome({ explanation })?.explanation).toBe(explanation);
  });

  it("shortens long text at a word", () => {
    const title = "word ".repeat(100);
    const kept = parseOutcome({ title })?.title ?? "";
    expect(kept.length).toBeLessThanOrEqual(EXPLANATION_LIMITS.TITLE);
    expect(kept.endsWith("word…")).toBe(true);
    const solid = "😀".repeat(100);
    const cut = parseOutcome({ title: solid })?.title ?? "";
    expect(cut.isWellFormed()).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(EXPLANATION_LIMITS.TITLE);
  });

  it("cleans every string of a visual and a passage label", () => {
    const dirty = (text: string) => `\u202e[${text}](https://example.com)\n`;
    const row = { label: dirty("a"), result: dirty("b") };
    const visuals = [
      {
        kind: "comparison",
        before: [{ text: dirty("a"), change: "removed" }],
        after: [{ text: dirty("b") }],
      },
      {
        kind: "cases",
        rows: [row, row].map(({ label }) => ({
          label,
          before: dirty("a"),
          after: dirty("b"),
        })),
      },
      { kind: "results", rows: [row, row] },
      {
        kind: "steps",
        steps: [
          { label: dirty("a"), detail: dirty("b") },
          { label: dirty("a") },
        ],
      },
      {
        kind: "table",
        columns: [dirty("a"), dirty("b")],
        rows: [[dirty("a"), dirty("b")]],
      },
    ];
    for (const visual of visuals) {
      const parsed = parseVisual({ ...visual, caption: dirty("a") });
      expect(parsed).toBeDefined();
      expect(JSON.stringify(parsed)).not.toMatch(/\u202e|example|\\n/u);
    }
    const outcome = parseOutcome({ first: { ...FIRST, label: dirty("a") } });
    expect(outcome?.first?.label).toBe("a");
  });
});

describe("visuals", () => {
  const caption = "A paid booking";
  const row = { label: "Two days before", result: "Free" };

  it("keeps each kind as sent", () => {
    const visuals = [
      {
        kind: "comparison",
        caption,
        before: [{ text: "Call the desk", change: "removed" }],
        after: [{ text: "Edit online", change: "added" }, { text: "Pay" }],
      },
      {
        kind: "cases",
        caption,
        rows: [
          { label: "A week before", before: "Free", after: "Free" },
          { label: "Two days before", before: "Charged", after: "Free" },
        ],
      },
      { kind: "results", caption, rows: [row, row] },
      {
        kind: "steps",
        caption,
        steps: [
          { label: "Choose a date", detail: "The old one is held" },
          { label: "Confirm" },
        ],
      },
      {
        kind: "table",
        caption,
        columns: ["Booking", "Fee"],
        rows: [["Paid", "None"]],
      },
      { kind: "pictures", caption, before: 1, after: 2 },
    ];
    for (const visual of visuals) {
      expect(parseVisual(visual)).toEqual(visual);
    }
  });

  it("reads numbers and drops what it does not know", () => {
    const rows = [{ label: "Status", result: 200, tone: "great" }, row];
    expect(parseVisual({ kind: "results", caption, rows })).toEqual({
      kind: "results",
      caption,
      rows: [{ label: "Status", result: "200" }, row],
    });
    const steps = [{ label: "Choose", detail: "" }, row];
    expect(parseVisual({ kind: "steps", caption, steps })).toEqual({
      kind: "steps",
      caption,
      steps: [{ label: "Choose" }, { label: row.label }],
    });
    const entry = { text: "Pay", change: "moved" };
    const sides = { before: [entry], after: [entry] };
    expect(parseVisual({ kind: "comparison", caption, ...sides })).toEqual({
      kind: "comparison",
      caption,
      before: [{ text: "Pay" }],
      after: [{ text: "Pay" }],
    });
  });

  it("keeps the changed screen without an earlier one it cannot read", () => {
    const pictures = { kind: "pictures", caption, after: 2 };
    for (const before of [undefined, 0, "first"]) {
      expect(parseVisual({ ...pictures, before })).toEqual(pictures);
    }
  });

  it.each([
    ["an unknown kind", { kind: "chart", rows: [row, row] }],
    ["a blank caption", { kind: "results", caption: "", rows: [row, row] }],
    ["one result", { kind: "results", rows: [row] }],
    [
      "a case with no old behaviour",
      {
        kind: "cases",
        rows: [row, row].map((item) => ({ ...item, after: "a" })),
      },
    ],
    [
      "a blank result",
      { kind: "results", rows: [row, { ...row, result: "" }] },
    ],
    [
      "too many results",
      { kind: "results", rows: Array.from({ length: 9 }, () => row) },
    ],
    ["an empty side", { kind: "comparison", before: [], after: [] }],
    [
      "choices shown one at a time",
      {
        kind: "states",
        states: ["Paid", "Unpaid"].map((label) => ({ label, rows: [row] })),
      },
    ],
    ["pictures without the changed screen", { kind: "pictures", before: 1 }],
    ["one step", { kind: "steps", steps: [{ label: "Choose" }] }],
    [
      "six steps",
      {
        kind: "steps",
        steps: Array.from({ length: 6 }, () => ({ label: "Go" })),
      },
    ],
    ["one column", { kind: "table", columns: ["Fee"], rows: [["None"]] }],
    [
      "an uneven table",
      { kind: "table", columns: ["Booking", "Fee"], rows: [["Paid"]] },
    ],
  ])("drops %s and keeps the outcome", (_reason, visual) => {
    const outcome = parseOutcome({ visual: { caption, ...visual } });
    expect(outcome?.title).toBe(OUTCOME.title);
    expect(outcome).not.toHaveProperty("visual");
  });
});

it.each([
  ["Tick **Include Receipt on GitHub**", "Tick Include Receipt on GitHub"],
  ["**Note**: it’s *always* sent.", "Note: it’s always sent."],
  ["***Only*** the __old rows__ _stay_.", "Only the old rows stay."],
  ["**Only *new* rows** and *a **b** c*", "Only new rows and a b c"],
  ["**Set `a * b` first**, then go", "Set `a * b` first, then go"],
  ["**[Docs](https://example.com)** help", "Docs help"],
  ["## Paid bookings\n### Keep their price", "Paid bookings Keep their price"],
])("drops the Markdown marks of %j", (explanation, text) => {
  expect(parseOutcome({ explanation })?.explanation).toBe(text);
});

it.each([
  "a * b * c and 2*3*4",
  "**/*.ts and src/**/*.test.ts, then dist/**",
  "*.ts, *.js or (*.md|*.mdx)",
  "*args and **kwargs reach __init__ and __main__",
  "snake_case, a_b_c and _private names",
  "`**bold**`, ``_a_ `b` *c*`` and `[a](https://b.c)`",
  "# of seats and issue #12",
  "One ** alone and one * alone",
])("keeps %j as written", (explanation) => {
  expect(parseOutcome({ explanation })?.explanation).toBe(explanation);
});

describe("the change the title names", () => {
  function misses(entries: readonly unknown[], titleChanges: number[]) {
    const outcomes = entries.map((entry) => ({ ...OUTCOME, entry }));
    const result = parse({ ...REPLY, outcomes });
    return result.ok && missesTitle(result.value, titleChanges);
  }

  it("is missing when every outcome explains another change", () => {
    expect(misses([2, 5], [1])).toBe(true);
    expect(misses([2, "1"], [1])).toBe(false);
    expect(misses([3], [1, 3])).toBe(false);
  });

  it("keeps a numeric title reference beside another outcome without a retry", () => {
    expect(misses(["1.0", 2], [1])).toBe(false);
  });

  it("is not judged without numbers on both sides", () => {
    expect(misses([undefined, "none"], [1])).toBe(false);
    expect(misses([2], [])).toBe(false);
  });

  it("is asked for ahead of the pull request's own text", () => {
    const packet = `${EXPLANATION_PROMPT}\nTitle: "Faster refunds"\n`;
    const asked = askForTitle(packet, EXPLANATION_PROMPT, [1, 3]);
    expect(asked.startsWith(EXPLANATION_PROMPT)).toBe(true);
    const added = asked.slice(EXPLANATION_PROMPT.length);
    expect(added).toMatch(/^\n[^\n]*entry 1 or 3[^\n]*\nTitle: /u);
    expect(added.endsWith('Title: "Faster refunds"\n')).toBe(true);
  });
});
