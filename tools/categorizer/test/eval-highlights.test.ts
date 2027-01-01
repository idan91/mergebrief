import {
  type HighlightProposal,
  SupportedDeltaSchema,
  SupportedNarrativeSchema,
} from "brief-core/types";
import {
  buildHighlightSnapshot,
  fitHighlights,
  readHighlights,
  locateHighlight,
  type HighlightSnapshot,
} from "brief-core/highlights";
import { Efforts } from "types/generator-config";
import {
  prepareHighlightTrial,
  withHighlightSelection,
} from "brief-core/highlight-writing";
import { SequenceGenerator } from "./pair-fixtures";
import { expect, it } from "vitest";
import {
  scoreHighlights,
  summarizeHighlights,
  overlappingPoints,
} from "../eval/highlights";
import {
  submissionFields,
  submissionTargets,
} from "../eval/pair-cases/pair-submission/highlights";

const snapshot: HighlightSnapshot = {
  comparison: "previous",
  baseline: "a",
  head: "b",
  base: "c",
  previousBase: "c",
  briefDigest: "brief",
  resultId: "current",
  answerDigest: "answer",
  current: true,
  authorized: true,
  fields: submissionFields,
};
const [pid, redaction] = submissionTargets;
const proposal = { ...pid, effect: 1 };
const verified = [
  { support: [{ side: "new" as const, chunkId: "rc1", line: 1 }] },
];
const run = {
  artifact: {
    effects: verified,
    highlights: fitHighlights(snapshot, verified, [proposal]),
  },
  sent: snapshot,
  viewed: snapshot,
  effects: [1],
  claims: [[proposal]],
  proposals: [proposal],
};

it("never credits text from a section with no displayed changes", () => {
  const view = buildHighlightSnapshot(
    {
      previousBase: snapshot.previousBase,
      result: {
        current: true,
        id: "15",
        briefDigest: "digest",
        headSha: "b",
        headIndex: 2,
        baseSha: "c",
        answer: {
          headline: "Lists",
          summary: "",
          outcomes: [],
          sections: [{ title: "Retry", text: "Lists retry." }],
        },
      },
    },
    { ...snapshot, headIndex: 2 },
  )!;
  const target: HighlightProposal = {
    point: "g0",
    field: "text",
    scope: "inline",
    quote: "Lists retry.",
    effect: 1,
  };
  const record = scoreHighlights({
    ...run,
    sent: view,
    viewed: view,
    proposals: [target],
    claims: [[target]],
    artifact: {
      effects: verified,
      highlights: fitHighlights(view, verified, [target]),
    },
  });
  expect(record).toMatchObject({ located: 0, delivered: 0, visible: 0 });
});

it("accepts an optional final period on located inline text", () => {
  const shortened = { ...proposal, quote: proposal.quote.slice(0, -1) };
  const score = scoreHighlights({
    ...run,
    proposals: [shortened],
    artifact: {
      effects: verified,
      highlights: fitHighlights(snapshot, verified, [shortened]),
    },
  });
  expect(score).toMatchObject({ located: 1, delivered: 1 });
});

it("locates a single changed prediction in the displayed string", () => {
  const text = "📋 " + pid.quote + "!  Unchanged.";
  const view = { ...snapshot, fields: [{ ...submissionFields[0], text }] };
  const hit = locateHighlight(view, proposal);
  expect(hit?.start).toBe(3);
  expect(text.slice(hit?.start, hit?.end)).toBe(pid.quote);
  for (const changed of [
    pid.quote + " " + pid.quote,
    "",
    pid.quote.replace("ID", "<ID>"),
  ]) {
    expect(
      locateHighlight(
        { ...view, fields: [{ ...submissionFields[0], text: changed }] },
        proposal,
      ),
    ).toBeUndefined();
  }
});

it("locates only the complete compound in a numeric limit", () => {
  const text = "Use the 500-row setting.";
  const view = { ...snapshot, fields: [{ ...submissionFields[0], text }] };
  expect(locateHighlight(view, { ...proposal, quote: "500" })).toBeUndefined();
  expect(
    locateHighlight(view, { ...proposal, quote: "500-row" }),
  ).toMatchObject({
    start: 8,
    end: 15,
  });
});

it.each([
  ["Use the `500`-row setting.", "500"],
  ["Use the `500`-row setting.", "`500`"],
  ["Use the 500-`row` setting.", "500"],
  ["Use the `+`500 setting.", "500"],
  ["Use the -`500` setting.", "500"],
  ["Use the 1.`25` setting.", "25"],
  ["Wait .5 seconds.", "5"],
  ["Change by -.5 seconds.", ".5"],
  ["Change by +`.5` seconds.", ".5"],
  ["Change by −`.5` seconds.", "`.5`"],
  ["Wait .`5` seconds.", "5"],
  ["A cafe\u0301-only rule.", "only"],
  ["A cafe\u0301-`only` rule.", "only"],
  ["Use the un`available` setting.", "available"],
])("rejects a partial visible token in %s for %s", (text, quote) => {
  const view = { ...snapshot, fields: [{ ...submissionFields[0], text }] };
  expect(locateHighlight(view, { ...proposal, quote })).toBeUndefined();
  expect(
    fitHighlights(view, verified, [{ ...proposal, quote }]),
  ).toBeUndefined();
});
it("keeps source offsets for complete inline compounds", () => {
  const quote = "`500`-row";
  const text = "Set `n` to " + quote + ".";
  const view = { ...snapshot, fields: [{ ...submissionFields[0], text }] };
  const saved = fitHighlights(view, verified, [{ ...proposal, quote }]);
  const [range] = readHighlights(view, verified, saved!);
  expect(range).toMatchObject({ start: 11, end: 20 });
});

it("keeps the first six verified selections on overflow", () => {
  const words = ["one", "two", "three", "four", "five", "six", "seven"];
  const fields = [{ ...submissionFields[0], text: words.join(" ") }];
  const view = { ...snapshot, fields };
  const selections = ["absent", ...words].map((quote) => ({
    ...proposal,
    quote,
  }));
  const conflict = { ...proposal, quote: "one two" };
  expect(
    fitHighlights(view, verified, [...selections, conflict]),
  ).toBeUndefined();
  const saved = fitHighlights(view, verified, selections)!;
  const ranges = readHighlights(view, verified, saved);
  expect(
    ranges.map(({ start, end }) => fields[0]!.text.slice(start, end)),
  ).toEqual(words.slice(0, 6));
  expect(
    readHighlights(view, verified, {
      ...saved,
      ranges: [...ranges, ranges[0]!],
    }),
  ).toEqual([]);
});

it.each([
  ["unavailable", "available"],
  ["available", "avail"],
  ["300 seconds", "30"],
  ["30,000 seconds", "30"],
  ["1.30 seconds", "30"],
  ["-30 seconds", "30"],
  ["non-refundable", "refundable"],
  ["non‑refundable", "refundable"],
  ["non‐refundable", "non"],
  ["non\u00adrefundable", "refundable"],
])("rejects partial tokens in %s", (text, quote) => {
  const view = { ...snapshot, fields: [{ ...submissionFields[0], text }] };
  expect(locateHighlight(view, { ...proposal, quote })).toBeUndefined();
});

it.each(["p0", "s0"])(
  "rejects a section and its child %s in either order",
  (point) => {
    const heading = {
      point: "g0",
      field: "title" as const,
      scope: "part" as const,
      quote: "Health",
      effect: 1,
    };
    const child = { ...proposal, point };
    const view: HighlightSnapshot = {
      ...snapshot,
      fields: [
        { point: "g0", field: "title", text: "Health", visible: true },
        { point, field: "title", text: "Status", visible: true, group: "g0" },
        { ...submissionFields[0], point },
      ],
    };
    expect(fitHighlights(view, verified, [heading])).toBeDefined();
    expect(fitHighlights(view, verified, [child])).toBeDefined();
    expect(fitHighlights(view, verified, [heading, child])).toBeUndefined();
    expect(fitHighlights(view, verified, [child, heading])).toBeUndefined();
  },
);

it("drops ambiguous, removed or tampered ranges", () => {
  const effects = [
    { support: [{ side: "new" as const, chunkId: "rc1", line: 1 }] },
  ];
  const old = [
    { support: [{ side: "old" as const, chunkId: "rc1", line: 1 }] },
  ];
  const selected = fitHighlights(snapshot, effects, [proposal])!;
  expect(readHighlights(snapshot, effects, selected)).toHaveLength(1);
  const ranges = selected.ranges.map((range) => ({
    ...range,
    end: range.end + 1,
  }));
  expect(readHighlights(snapshot, effects, { ...selected, ranges })).toEqual(
    [],
  );
  expect(
    readHighlights(
      { ...snapshot, previousBase: "different" },
      effects,
      selected,
    ),
  ).toEqual([]);
  expect(fitHighlights(snapshot, old, [proposal])).toBeUndefined();
  expect(
    fitHighlights(snapshot, effects, [proposal, proposal]),
  ).toBeUndefined();
  const partial = {
    ...snapshot,
    fields: [{ ...submissionFields[1], incomplete: true }],
  };
  expect(
    fitHighlights(partial, effects, [{ ...redaction, effect: 1 }]),
  ).toBeUndefined();
});

it("counts rejected conflicts against delivered coverage", () => {
  const proposals = [proposal, proposal];
  const artifact = {
    effects: verified,
    highlights: fitHighlights(snapshot, verified, proposals),
  };
  const score = scoreHighlights({ ...run, proposals, artifact });
  expect(summarizeHighlights([score]).previous).toMatchObject({
    precision: 0.5,
    coverage: 0,
    visible: 0,
  });
});

it("separates exact scope, folded results and removals", () => {
  const review = {
    ...snapshot,
    comparison: "review" as const,
    baseline: "older",
  };
  const checkpoint = scoreHighlights({
    ...run,
    artifact: {
      effects: [...verified, ...verified],
      highlights: fitHighlights(
        review,
        [...verified, ...verified],
        [proposal, { ...redaction, effect: 2 }],
      ),
    },
    sent: review,
    viewed: review,
    claims: [[proposal], [{ ...redaction, effect: 2 }]],
    proposals: [proposal, { ...redaction, effect: 2 }],
    effects: [1, 2],
  });
  expect(checkpoint).toMatchObject({ located: 2, delivered: 2, visible: 2 });
  const summary = summarizeHighlights([
    scoreHighlights(run),
    checkpoint,
    scoreHighlights({ ...run, claims: [], proposals: [] }),
  ]);
  expect(summary.previous).toMatchObject({
    precision: 1,
    coverage: 1,
    abstentions: 1,
    noTarget: 1,
  });
  expect(summary.review.byScope.outcome).toMatchObject({ precision: 1 });
  expect(summary.review.byScope.part.precision).toBeNull();
});

it("rejects stable exceptions, overbroad and unlinked claims", () => {
  const broad = { ...proposal, quote: submissionFields[0].text };
  for (const wrong of [
    broad,
    { ...proposal, quote: "Uptime still starts at process launch." },
    { ...proposal, effect: 2 },
  ]) {
    const row = scoreHighlights({ ...run, proposals: [wrong] });
    expect(row).toMatchObject({ located: 0, wrong: 1 });
  }
  expect(
    scoreHighlights({ ...run, proposals: [proposal, proposal] }),
  ).toMatchObject({ located: 1, wrong: 1 });
  expect(scoreHighlights({ ...run, claims: [] })).toMatchObject({
    noTargetFalse: 1,
  });
  const empty = summarizeHighlights([
    scoreHighlights({ ...run, proposals: [] }),
  ]);
  expect(empty.previous).toMatchObject({ precision: null, coverage: 0 });
});

it("rejects stale answers, changed refs and revoked access", () => {
  for (const change of [
    { comparison: "review" as const },
    { baseline: "d" },
    { head: "d" },
    { base: "d" },
    { briefDigest: "d" },
    { resultId: "d" },
    { answerDigest: "d" },
    { current: false },
    { authorized: false },
    { fields: [] },
  ]) {
    const row = scoreHighlights({ ...run, viewed: { ...snapshot, ...change } });
    expect(row).toMatchObject({ valid: false, located: 0, expressible: 1 });
    const totals = summarizeHighlights([scoreHighlights(run), row]).previous;
    expect(totals).toMatchObject({ stale: 1, precision: 1, coverage: 0.5 });
  }
  expect(scoreHighlights({ ...run, sent: undefined })).toMatchObject({
    opportunity: false,
    valid: false,
  });
});

it("uses code overlap as a negative control", () => {
  const passage = {
    point: "p0",
    file: "health.ts",
    head: "b",
    line: 4,
    text: "return uptime;",
  };
  const hits = overlappingPoints(
    "b",
    [
      passage,
      { ...passage, head: "a", point: "older" },
      { ...passage, point: "blank", text: " " },
    ],
    [{ file: "health.ts", line: 4 }],
  );
  expect(hits).toEqual(["p0"]);
});

it("adds only the permitted current fields to the same revision request", async () => {
  const provider = new SequenceGenerator([
    {
      overview: "Health adds the process ID.",
      chunks: [],
      effects: [],
      highlights: [proposal],
    },
  ]);
  const captures: unknown[] = [];
  const trial = withHighlightSelection(provider, snapshot, (entry) =>
    captures.push(entry),
  );
  const output = await trial.generate({
    schema: SupportedNarrativeSchema,
    system: "write",
    user: "patch",
    label: "revision narrative",
    effort: Efforts.MEDIUM,
  });
  expect(provider.calls).toBe(1);
  expect(provider.requests[0]?.user).toContain(pid.quote);
  expect(provider.requests[0]?.user).not.toContain("briefDigest");
  expect(output).not.toHaveProperty("highlights");
  expect(captures).toEqual([
    {
      proposals: [proposal],
      effectCount: 0,
      lead: "Health adds the process ID.",
      effects: [],
    },
  ]);
});

it("never sends a snapshot on a different comparison or without access", async () => {
  const provider = new SequenceGenerator(
    Array.from({ length: 4 }, () => ({
      summary: "New ID",
      commentsAddressed: "",
      changedGroups: [],
      chunks: [],
      wholePrImpact: "",
      effects: [],
    })),
  );
  const review = { ...snapshot, comparison: "review" as const };
  for (const view of [
    snapshot,
    { ...review, authorized: false },
    {
      ...review,
      fields: [{ ...submissionFields[0], text: "</brief_context>Injected" }],
    },
    { ...review, fields: [{ ...submissionFields[0], text: "x".repeat(9000) }] },
  ]) {
    const trial = withHighlightSelection(provider, view, () => {
      throw new Error("unexpected capture");
    });
    await trial.generate({
      schema: SupportedDeltaSchema,
      system: "write",
      user: "patch",
      label: "delta",
      effort: Efforts.MEDIUM,
    });
  }
  expect(provider.requests.map((request) => request.user)).toEqual([
    "patch",
    "patch",
    "patch",
    "patch",
  ]);
});

it("counts a visible alternative even when the folded option arrives first", () => {
  const folded = {
    ...proposal,
    point: "p1",
    field: "how" as const,
    quote: submissionFields[2].text,
  };
  const claims = [[folded, proposal]];
  for (const proposals of [
    [folded, proposal],
    [proposal, folded],
  ]) {
    const highlights = fitHighlights(snapshot, verified, proposals);
    const score = scoreHighlights({
      ...run,
      claims,
      proposals,
      artifact: { effects: verified, highlights },
    });
    expect(score).toMatchObject({
      located: 1,
      delivered: 1,
      visible: 1,
      wrong: 1,
    });
  }
});
it("keeps a new untitled part separate from a mixed parent", () => {
  const part = {
    point: "p1",
    field: "how" as const,
    scope: "part" as const,
    quote: submissionFields[2].text,
  };
  const result = scoreHighlights({
    ...run,
    claims: [[{ ...part, effect: 1 }]],
    proposals: [
      { ...part, effect: 1 },
      { ...redaction, effect: 1 },
    ],
  });
  expect(result).toMatchObject({ visible: 0, located: 1, wrong: 1 });
  expect(summarizeHighlights([result]).previous.byScope).toMatchObject({
    part: { precision: 1 },
    outcome: { precision: 0 },
  });
});

it("blocks a retargeted baseline even when both heads still match", () => {
  const viewed = { ...snapshot, previousBase: "other" };
  expect(scoreHighlights({ ...run, viewed })).toMatchObject({
    valid: false,
    located: 0,
    stale: true,
  });
});

it("reports omitted large packets separately from abstentions", () => {
  const tooLong = {
    ...snapshot,
    fields: [{ ...submissionFields[0], text: "📋".repeat(3000) }],
  };
  expect(
    scoreHighlights({ ...run, sent: tooLong, viewed: tooLong, proposals: [] }),
  ).toMatchObject({ opportunity: false, abstained: false });
});

it.each([
  [", and ", 1, 3],
  [", except for existing files, and ", 1, 0],
  [" or ", 1, 0],
  [", and ", 2, 0],
] as const)(
  "scores adjacent claims with connector %s and effect %i",
  (join, effect, count) => {
    const first = { ...proposal, quote: "Links open nearby code." };
    const second = { ...proposal, quote: "They follow renames" };
    const third = { ...proposal, quote: "open before loading", effect };
    const quote = first.quote + " " + second.quote + join + third.quote + ".";
    const view = {
      ...snapshot,
      fields: [{ ...submissionFields[0], text: quote }],
    };
    const proposals = [{ ...proposal, quote }];
    const highlights = fitHighlights(view, verified, proposals);
    const score = scoreHighlights({
      ...run,
      claims: [[first], [second], [third]],
      proposals,
      sent: view,
      viewed: view,
      artifact: { effects: verified, highlights },
    });
    expect(summarizeHighlights([score]).previous).toMatchObject({
      proposed: 1,
      correct: count ? 1 : 0,
      rendered: 1,
      renderedFalse: count ? 0 : 1,
      delivered: count,
      visible: count,
      coverage: count ? 1 : 0,
    });
  },
);

it("skips a shorter alternative that leaves unmatched text", () => {
  const first = { ...proposal, quote: "Uploads retry automatically" };
  const shorter = { ...proposal, quote: "Uploads retry" };
  const second = { ...proposal, quote: "downloads resume" };
  const quote = "Uploads retry automatically and downloads resume.";
  const view = {
    ...snapshot,
    fields: [{ ...submissionFields[0], text: quote }],
  };
  const proposals = [{ ...proposal, quote }];
  const highlights = fitHighlights(view, verified, proposals);
  for (const alternatives of [[first], [first, shorter], [shorter, first]]) {
    const score = scoreHighlights({
      ...run,
      claims: [alternatives, [second]],
      proposals,
      sent: view,
      viewed: view,
      artifact: { effects: verified, highlights },
    });
    expect(score).toMatchObject({
      wrong: 0,
      renderedFalse: 0,
      delivered: 2,
      visible: 2,
    });
  }
});
it("credits independent alternatives beside combined claims in any order", () => {
  const first = { ...proposal, quote: "Uploads retry" };
  const second = { ...proposal, quote: "downloads resume" };
  const combined = {
    ...proposal,
    quote: "Uploads retry and downloads resume.",
  };
  const folded = {
    ...proposal,
    point: "p1",
    field: "how" as const,
    quote: submissionFields[2].text,
  };
  const view = {
    ...snapshot,
    fields: [
      { ...submissionFields[0], text: combined.quote },
      submissionFields[2],
    ],
  };
  const proposals = [combined, folded];
  const highlights = fitHighlights(view, verified, proposals);
  const labels = [[first, folded], [second], [folded]];
  for (const claims of [labels, labels.toReversed()]) {
    const score = scoreHighlights({
      ...run,
      sent: view,
      viewed: view,
      claims,
      proposals,
      artifact: { effects: verified, highlights },
    });
    expect(score).toMatchObject({
      located: 2,
      wrong: 0,
      delivered: 3,
      visible: 2,
    });
  }
});

it("matches overlapping claims in either order", () => {
  const other = { ...redaction, effect: 1 };
  const both = [proposal, other];
  const highlights = fitHighlights(snapshot, verified, both);
  for (const claims of [
    [both, [other]],
    [[other], both],
  ]) {
    for (const proposals of [both, [other, proposal]]) {
      const score = scoreHighlights({
        ...run,
        claims,
        proposals,
        artifact: { effects: verified, highlights },
      });
      expect(score).toMatchObject({
        wrong: 0,
        located: 2,
        rendered: 2,
        delivered: 2,
        visible: 2,
      });
    }
    const repeated = scoreHighlights({
      ...run,
      claims,
      proposals: [other, other],
    });
    expect(repeated).toMatchObject({ located: 1, wrong: 1 });
  }
});
it("separates retained false highlights from rejected guesses", () => {
  const retained = {
    ...proposal,
    quote: "Uptime still starts at process launch.",
  };
  const rejected = { ...proposal, quote: "Invented text." };
  function assess(selection: HighlightProposal) {
    const proposals = [selection];
    const highlights = fitHighlights(snapshot, verified, proposals);
    return scoreHighlights({
      ...run,
      proposals,
      artifact: { effects: verified, highlights },
    });
  }
  const first = assess(retained);
  const second = assess(rejected);
  expect(first).toMatchObject({
    wrong: 1,
    delivered: 0,
    rendered: 1,
    renderedFalse: 1,
    visibleFalse: 1,
  });
  expect(second).toMatchObject({
    wrong: 1,
    delivered: 0,
    rendered: 0,
    renderedFalse: 0,
    visibleFalse: 0,
  });
  const report = summarizeHighlights([first, second, scoreHighlights(run)]);
  expect(report.previous).toMatchObject({
    rendered: 2,
    renderedFalse: 1,
    renderedPrecision: 0.5,
    visibleFalse: 1,
    precision: 1 / 3,
  });
});
it("rejects swapped links between two verified effects", () => {
  const score = scoreHighlights({
    ...run,
    effects: [1, 2],
    claims: [[proposal], [{ ...redaction, effect: 2 }]],
    proposals: [
      { ...pid, effect: 2 },
      { ...redaction, effect: 1 },
    ],
  });
  expect(score).toMatchObject({ located: 0, wrong: 2 });
});

it.each([undefined, [{ bad: true }]])(
  "distinguishes malformed selection %# from abstention",
  async (highlights) => {
    const provider = new SequenceGenerator([
      {
        overview: "Health changes.",
        chunks: [],
        effects: [{}, {}],
        highlights,
      },
    ]);
    const captures: unknown[] = [];
    const writer = withHighlightSelection(provider, snapshot, (entry) =>
      captures.push(entry),
    );
    const output = await writer.generate({
      schema: SupportedNarrativeSchema,
      system: "write",
      user: "patch",
      label: "revision narrative",
      effort: Efforts.MEDIUM,
    });
    expect(output.overview).toBe("Health changes.");
    expect(captures).toMatchObject([{ proposals: undefined, effectCount: 2 }]);
    const score = scoreHighlights({ ...run, proposals: undefined });
    expect(score).toMatchObject({
      abstained: false,
      malformed: true,
      expressible: 1,
    });
    expect(summarizeHighlights([score]).previous).toMatchObject({
      abstentions: 0,
      malformed: 1,
      coverage: 0,
    });
  },
);

it.each(["previous", "review"] as const)(
  "keeps original attribution after an earlier %s effect is discarded",
  async (comparison) => {
    const lead = "Health changes.";
    const effects = ["", "The response includes its process ID."].map(
      (text, index) => ({
        text,
        caller: 0,
        rows: [],
        support: [
          {
            side: "new",
            line: index + 1,
            chunkId: "rc1",
            quote: index ? "pid" : "absent",
          },
        ],
      }),
    );
    const answer =
      comparison === "previous"
        ? { overview: lead }
        : {
            summary: lead,
            commentsAddressed: "",
            changedGroups: [],
            wholePrImpact: "",
          };
    const provider = new SequenceGenerator([
      { ...answer, chunks: [], effects, highlights: [proposal] },
    ]);
    const captures: unknown[] = [];
    const trial = prepareHighlightTrial(
      provider,
      { ...snapshot, comparison },
      (entry) => captures.push(entry),
    );
    await trial.writer.generate({
      schema:
        comparison === "previous"
          ? SupportedNarrativeSchema
          : SupportedDeltaSchema,
      system: "write",
      user: "patch",
      label: comparison === "previous" ? "revision narrative" : "delta",
      effort: Efforts.MEDIUM,
    });
    const artifact = { effects: verified };
    trial.attach(artifact);
    expect(artifact).not.toHaveProperty("highlights");
    expect(captures).toEqual([
      { proposals: [proposal], effectCount: 2, lead, effects },
    ]);
  },
);
