import { describe, expect, it } from "vitest";

import { createI18n } from "i18n";
import { SearchRowKinds, SearchStatuses, type SearchListRow } from "./types";
import {
  buildListRows,
  describeSearchResults,
  findEdgeOptionIndex,
  findOpenOptionIndex,
  findSteppedOptionIndex,
  pairWindowRows,
  resolveSearchStatus,
  splitIntoGroupRuns,
} from "./utils";

interface Fruit {
  id: string;
  season?: string;
}

function readId(fruit: Fruit): string {
  return fruit.id;
}

function readSeason(fruit: Fruit): string | undefined {
  return fruit.season;
}

function describeRows(rows: readonly SearchListRow<Fruit>[]): string[] {
  return rows.map((row) =>
    row.kind === SearchRowKinds.OPTION
      ? `${row.position}:${row.value}`
      : `# ${row.group}`,
  );
}

const SUMMER: Fruit[] = [
  { id: "peach", season: "Summer" },
  { id: "plum", season: "Summer" },
];
const WINTER: Fruit[] = [{ id: "pear", season: "Winter" }];

describe("buildListRows", () => {
  it("lists every page's rows in order, numbered from one", () => {
    const rows = buildListRows([SUMMER, WINTER], readId, undefined);

    expect(describeRows(rows)).toEqual(["1:peach", "2:plum", "3:pear"]);
  });

  it("opens each group with its header, across a page break", () => {
    const more: Fruit[] = [{ id: "quince", season: "Winter" }];
    const rows = buildListRows([SUMMER, WINTER, more], readId, readSeason);

    expect(describeRows(rows)).toEqual([
      "# Summer",
      "1:peach",
      "2:plum",
      "# Winter",
      "3:pear",
      "4:quince",
    ]);
  });

  it("draws no header over rows that name no group", () => {
    const loose: Fruit[] = [{ id: "fig" }, ...WINTER];
    const rows = buildListRows([loose], readId, readSeason);

    expect(describeRows(rows)).toEqual(["1:fig", "# Winter", "2:pear"]);
  });

  it("keeps the first of two rows that share a value", () => {
    const repeated: Fruit[] = [{ id: "plum", season: "Winter" }, ...WINTER];
    const rows = buildListRows([SUMMER, repeated], readId, undefined);

    expect(describeRows(rows)).toEqual(["1:peach", "2:plum", "3:pear"]);
  });
});

const GROUPED = buildListRows([SUMMER, WINTER], readId, readSeason);

describe("findSteppedOptionIndex", () => {
  it("steps over a group header", () => {
    expect(findSteppedOptionIndex(GROUPED, 2, 1, true)).toBe(4);
    expect(findSteppedOptionIndex(GROUPED, 4, -1, true)).toBe(2);
  });

  it("wraps past either end of a list that wraps", () => {
    expect(findSteppedOptionIndex(GROUPED, 4, 1, true)).toBe(1);
    expect(findSteppedOptionIndex(GROUPED, 1, -1, true)).toBe(4);
  });

  it("stays on the end row of a list that does not wrap", () => {
    expect(findSteppedOptionIndex(GROUPED, 4, 1, false)).toBe(4);
    expect(findSteppedOptionIndex(GROUPED, 1, -1, false)).toBe(1);
  });

  it("starts from the nearest end when no row is active", () => {
    expect(findSteppedOptionIndex(GROUPED, undefined, 1, true)).toBe(1);
    expect(findSteppedOptionIndex(GROUPED, undefined, -1, true)).toBe(4);
  });

  it("starts from the first row when no row is active and nothing wraps", () => {
    expect(findSteppedOptionIndex(GROUPED, undefined, -1, false)).toBe(1);
  });

  it("finds nothing in a list with no option", () => {
    expect(findSteppedOptionIndex([], undefined, 1, true)).toBeUndefined();
  });
});

describe("findEdgeOptionIndex", () => {
  it("finds the first and the last option, never a header", () => {
    expect(findEdgeOptionIndex(GROUPED, 1)).toBe(1);
    expect(findEdgeOptionIndex(GROUPED, -1)).toBe(4);
  });
});

describe("findOpenOptionIndex", () => {
  it("opens on the first chosen row that is loaded", () => {
    expect(findOpenOptionIndex(GROUPED, ["pear", "plum"])).toBe(2);
  });

  it("opens on the first option when the chosen row is not loaded", () => {
    expect(findOpenOptionIndex(GROUPED, ["quince"])).toBe(1);
    expect(findOpenOptionIndex(GROUPED, [])).toBe(1);
  });
});

describe("splitIntoGroupRuns", () => {
  it("gathers mounted neighbours of one run, a far pinned row included", () => {
    const loose: Fruit[] = [{ id: "fig" }];
    const rows = buildListRows([loose, SUMMER, WINTER], readId, readSeason);
    const mounted = pairWindowRows(
      [0, 1, 2, 5].map((index) => ({ index, start: index * 10 })),
      rows,
    );
    const runs = splitIntoGroupRuns(mounted);

    expect(runs.map((run) => [run.run, run.group, run.entries.length])).toEqual(
      [
        [0, undefined, 1],
        [1, "Summer", 2],
        [2, "Winter", 1],
      ],
    );
  });

  it("keeps two runs of one group name apart", () => {
    const again: Fruit[] = [{ id: "cherry", season: "Summer" }];
    const rows = buildListRows([SUMMER, WINTER, again], readId, readSeason);
    const runs = splitIntoGroupRuns(
      pairWindowRows(
        rows.map((_, index) => ({ index, start: 0 })),
        rows,
      ),
    );

    expect(runs.map((run) => run.run)).toEqual([0, 1, 2]);
  });
});

describe("resolveSearchStatus", () => {
  const answered = {
    answered: true,
    optionCount: 3,
    hasNextPage: false,
    nextPageFailed: false,
  };

  it.each([
    [{ ...answered, answered: false }, false, SearchStatuses.LOADING],
    [{ ...answered, answered: false }, true, SearchStatuses.FAILED],
    [{ ...answered, optionCount: 0 }, false, SearchStatuses.EMPTY],
    [{ ...answered, hasNextPage: true }, false, SearchStatuses.MORE],
    [
      { ...answered, hasNextPage: true, nextPageFailed: true },
      true,
      SearchStatuses.MORE_FAILED,
    ],
    [answered, false, SearchStatuses.COMPLETE],
    [answered, true, SearchStatuses.COMPLETE],
  ])("reads %o with failed %s as %s", (progress, failed, status) => {
    expect(resolveSearchStatus(progress, failed)).toBe(status);
  });
});

describe("describeSearchResults", () => {
  const t = createI18n().t;

  it.each([
    [SearchStatuses.LOADING, 0, "", undefined],
    [SearchStatuses.FAILED, 0, "", "Couldn't load the results."],
    [SearchStatuses.EMPTY, 0, "", "No results."],
    [SearchStatuses.EMPTY, 0, "kiwi", "No results match “kiwi”."],
    [SearchStatuses.MORE, 10, "", "10 results loaded"],
    [SearchStatuses.COMPLETE, 1, "", "1 result loaded"],
    [SearchStatuses.COMPLETE, 1, "kiwi", "1 result matches “kiwi”"],
    [SearchStatuses.MORE, 20, "ki", "20 results match “ki”"],
    [SearchStatuses.MORE_FAILED, 10, "", "Couldn't load more results."],
  ])(
    "says of %s with %i rows for “%s”: %s",
    (status, optionCount, text, said) => {
      expect(describeSearchResults(t, { status, optionCount, text })).toBe(
        said,
      );
    },
  );
});
