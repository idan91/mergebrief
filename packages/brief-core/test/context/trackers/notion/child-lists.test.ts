/**
 * A ticket's lists are read ahead, a few at a time, and its text stays what
 * one list at a time writes in page order. Every bound holds: a list is asked
 * for once, a finished read asks for no list the page does not need, one that
 * stops early wastes at most what it holds, and nothing outlives the read.
 */
import { describe, expect, it } from "vitest";
import { ReadAheadBudget } from "../../../../src/context/trackers/notion/read-ahead-budget";
import { failRead } from "../../../../src/context/trackers/read-failure";
import { TicketUnreadReasons } from "../../../../src/types";
import {
  makeSections,
  PAGE_ID,
  readTicket,
  renderOneByOne,
  stubNotion,
  type Node,
} from "./helpers";

const LISTS_PER_READ = 50;
/** The list the walk needs, and three read ahead of it. */
const MOST_AT_ONCE = 4;
const MOST_HELD_AHEAD = 6;
const RANDOM_PAGES = 60;
/** Spreads small seeds, whose first draws would all be near zero. */
const SEED_STEP = 7_919_317;

/** Room for every read ahead, so only the ticket's own limits hold it back. */
class OpenBudget extends ReadAheadBudget {
  override tryStart(): boolean {
    return true;
  }
}

function makeParagraphs(prefix: string, count: number, text = "line"): Node[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    type: "paragraph",
    text: `${text} ${prefix}${index}`,
  }));
}

function makeChain(depth: number): Node {
  const children =
    depth === 0 ? makeParagraphs("end", 1) : [makeChain(depth - 1)];
  return { id: `c${depth}`, type: "toggle", text: `Level ${depth}`, children };
}

const PAGE_SHAPES: Record<string, Node[]> = {
  "nested lists": [
    {
      id: "a",
      type: "bulleted_list_item",
      text: "a",
      children: [
        {
          id: "a1",
          type: "bulleted_list_item",
          text: "a1",
          children: makeParagraphs("a1x", 2),
        },
        {
          id: "a2",
          type: "to_do",
          text: "a2",
          children: makeParagraphs("a2x", 1),
        },
      ],
    },
    {
      id: "b",
      type: "bulleted_list_item",
      text: "b",
      children: makeParagraphs("bx", 3),
    },
    { id: "end", type: "heading_2", text: "End" },
  ],
  tables: ["t1", "t2", "t3"].map((id) => ({
    id,
    type: "table",
    children: [
      { id: `${id}r1`, type: "table_row", cells: ["Case", id] },
      { id: `${id}r2`, type: "table_row", cells: ["one", "two"] },
    ],
  })),
  "toggles, some empty": [
    ...makeSections(9),
    { id: "empty", type: "toggle", text: "Nothing inside", children: [] },
    ...makeParagraphs("tail", 2),
  ],
  "synced blocks that show one source twice": [
    { id: "sync1", type: "synced_block", children: [makeChain(1)] },
    { id: "between", type: "paragraph", text: "between" },
    { id: "sync2", type: "synced_block", children: [makeChain(1)] },
  ],
  "over 100 children, nested ones among them": [
    ...makeParagraphs("first", 99),
    {
      id: "long",
      type: "toggle",
      text: "Long",
      children: makeParagraphs("deep", 230),
    },
    ...makeSections(5),
    ...makeParagraphs("last", 120),
  ],
  "deeper than the walk goes": [makeChain(12), ...makeSections(3)],
  "more lists than one read may ask for": makeSections(80),
  "more text than one read keeps": Array.from({ length: 12 }, (_, index) => ({
    id: `w${index}`,
    type: "toggle",
    text: `Wide ${index}`,
    children: makeParagraphs(`w${index}x`, 30, "long ".repeat(20)),
  })),
};

/** A small repeatable generator, so a failing page can be read again. */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function makeRandomPage(random: () => number): Node[] {
  let serial = 0;
  function makeNodes(depth: number): Node[] {
    const count = Math.floor(random() * (depth === 0 ? 14 : 5));
    return Array.from({ length: count }, () => {
      serial += 1;
      const node = { id: `n${serial}`, type: "toggle", text: `Node ${serial}` };
      const isParent = random() < 0.55 && depth < 10;
      return isParent ? { ...node, children: makeNodes(depth + 1) } : node;
    });
  }
  return makeNodes(0);
}

describe("the text of a ticket read ahead", () => {
  it.each(Object.entries(PAGE_SHAPES))(
    "is what one list at a time writes: %s",
    async (_shape, body) => {
      const expected = renderOneByOne(body);
      // Later lists answer first, so an order taken from the answers would show.
      let delayMs = 12;
      const notion = stubNotion(body, {
        delayMs: () => (delayMs = delayMs === 0 ? 12 : delayMs - 3),
      });

      const { text } = await readTicket(notion.transport);

      expect(text).toBe(expected.text);
      expect(notion.asked.length).toBeGreaterThanOrEqual(expected.lists);
      expect(notion.asked.length).toBeLessThanOrEqual(
        expected.lists + MOST_HELD_AHEAD,
      );
    },
  );

  it("is what one list at a time writes for random pages and answer orders", async () => {
    const seeds = Array.from(
      { length: RANDOM_PAGES },
      (_, index) => (index + 1) * SEED_STEP,
    );
    const pages = seeds.map((seed) => {
      const random = makeRandom(seed);
      const body = makeRandomPage(random);
      const notion = stubNotion(body, { delayMs: () => random() * 4 });
      return { body, notion };
    });
    const reads = await Promise.all(
      pages.map(({ notion }) => readTicket(notion.transport)),
    );

    const expected = pages.map(({ body }) => renderOneByOne(body).text);
    expect(reads.map(({ text }) => text)).toEqual(expected);
    expect(new Set(expected).size).toBeGreaterThan(RANDOM_PAGES / 2);
  });

  it("ends before the first list that cannot be read, whatever came after it", async () => {
    const notion = stubNotion(makeSections(6), {
      delayMs: (blockId) => (blockId === "s2" ? 15 : 1),
      answer: (blockId) =>
        blockId === "s2"
          ? failRead(TicketUnreadReasons.NO_CREDENTIAL, "notion answered 403")
          : undefined,
    });

    const { text, logs } = await readTicket(notion.transport);

    expect(text).toBe(
      "Section 0\n  Detail 0\nSection 1\n  Detail 1\nSection 2",
    );
    expect(logs[0]).toContain("block walk ended early (no-credential)");
    expect(notion.asked.filter((id) => id === "s2")).toHaveLength(1);
  });

  it("ends before a list that never answers and gives up on every other one", async () => {
    const notion = stubNotion(makeSections(6), {
      hung: new Set(["s2", "s4"]),
      timeoutMs: 60,
    });

    const { text, logs } = await readTicket(notion.transport);

    expect(text).toBe(
      "Section 0\n  Detail 0\nSection 1\n  Detail 1\nSection 2",
    );
    expect(logs[0]).toContain("block walk ended early (timeout)");
    expect(notion.state).toMatchObject({ inFlight: 0, givenUp: 2 });
  });

  it("fails when the page's own list cannot be read", async () => {
    const notion = stubNotion(makeSections(2), {
      answer: () => failRead(TicketUnreadReasons.NOT_FOUND, "gone"),
    });
    const { result } = await readTicket(notion.transport);
    expect(result).toMatchObject({
      ok: false,
      error: { reason: TicketUnreadReasons.NOT_FOUND },
    });
    expect(notion.asked).toEqual([PAGE_ID]);
  });
});

describe("the lists a ticket asks for", () => {
  it("overlap, and never more than four at once", async () => {
    const notion = stubNotion(makeSections(20), { delayMs: () => 3 });
    await readTicket(notion.transport);
    expect(notion.state.peak).toBe(MOST_AT_ONCE);
  });

  it("are each asked for once when the page is read whole", async () => {
    const body = PAGE_SHAPES["nested lists"] ?? [];
    const notion = stubNotion(body, { delayMs: () => 2 });
    await readTicket(notion.transport);
    expect(notion.asked.toSorted()).toEqual(
      [PAGE_ID, "a", "a1", "a2", "b"].toSorted(),
    );
  });

  it("are one alone for a page with nothing nested", async () => {
    const notion = stubNotion(makeParagraphs("p", 5));
    await readTicket(notion.transport);
    expect(notion.asked).toEqual([PAGE_ID]);
  });

  it("stop at the cap when no list holds another", async () => {
    const notion = stubNotion(makeSections(80), { delayMs: () => 1 });
    await readTicket(notion.transport, { budget: new OpenBudget() });
    expect(notion.asked).toHaveLength(LISTS_PER_READ);
  });

  it("run at most six ahead of a list that is slow to answer", async () => {
    const notion = stubNotion(makeSections(20), {
      hung: new Set(["s0"]),
      timeoutMs: 60,
    });
    await readTicket(notion.transport, { budget: new OpenBudget() });
    const slowOne = 1;
    expect(notion.state.peak).toBe(slowOne + MOST_HELD_AHEAD);
  });

  it("are given up as soon as the text is full", async () => {
    const full = { id: "p", type: "paragraph", text: "x".repeat(20_000) };
    const [first, ...others] = makeSections(4);
    const body = [{ ...first!, children: [full] }, ...others];
    const hung = new Set(["s1", "s2", "s3"]);
    const notion = stubNotion(body, { hung });

    const { text } = await readTicket(notion.transport);

    expect(text).toBe(renderOneByOne(body).text);
    await expect
      .poll(() => notion.state)
      .toMatchObject({
        inFlight: 0,
        givenUp: hung.size,
      });
  });

  it("go one at a time, to the end, while other tickets hold the shared room", async () => {
    const budget = new ReadAheadBudget();
    while (budget.tryStart()) {
      // Takes every place other tickets could hold.
    }
    const body = makeSections(6);
    const notion = stubNotion(body, { delayMs: () => 1 });

    const { text } = await readTicket(notion.transport, { budget });

    expect(text).toBe(renderOneByOne(body).text);
    expect(notion.state.peak).toBe(1);
  });

  it("share three reads ahead between tickets read at the same time", async () => {
    const budget = new ReadAheadBudget();
    let inFlight = 0;
    let peak = 0;
    const tickets = Array.from({ length: 4 }, () => {
      const { transport } = stubNotion(makeSections(10), { delayMs: () => 3 });
      return {
        ...transport,
        listBlockChildren: async (
          ...input: Parameters<typeof transport.listBlockChildren>
        ) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          const answer = await transport.listBlockChildren(...input);
          inFlight -= 1;
          return answer;
        },
      };
    });

    const reads = await Promise.all(
      tickets.map((transport) => readTicket(transport, { budget })),
    );

    const whole = renderOneByOne(makeSections(10)).text;
    expect(reads.map(({ text }) => text)).toEqual(tickets.map(() => whole));
    expect(peak).toBe(tickets.length + MOST_AT_ONCE - 1);
  });

  it("end with an aborted run, and their places go back to the shared room", async () => {
    const budget = new ReadAheadBudget();
    const controller = new AbortController();
    const hung = new Set(["s0", "s1", "s2", "s3"]);
    const notion = stubNotion(makeSections(9), { hung });
    const reading = readTicket(notion.transport, {
      budget,
      signal: controller.signal,
    });
    await expect.poll(() => notion.state.inFlight).toBe(MOST_AT_ONCE);
    const askedBefore = notion.asked.length;

    controller.abort();
    const { text } = await reading;
    await expect.poll(() => notion.state.inFlight).toBe(0);

    expect(text).toBe("Section 0");
    expect(notion.asked).toHaveLength(askedBefore);
    expect([1, 2, 3, 4].map(() => budget.tryStart())).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("leave a throw to the walk, which never reaches this one", async () => {
    const { transport } = stubNotion(makeSections(4), {
      answer: (blockId) => {
        if (blockId === "s2") {
          throw new Error("transport bug");
        }
        return blockId === "s0"
          ? failRead(TicketUnreadReasons.TIMEOUT, "reset")
          : undefined;
      },
      delayMs: (blockId) => (blockId === "s0" ? 15 : 0),
    });
    const { text } = await readTicket(transport);
    expect(text).toBe("Section 0");
  });
});
