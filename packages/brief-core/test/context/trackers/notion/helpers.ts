import { setTimeout as sleep } from "node:timers/promises";
import type { NotionTransport } from "../../../../src/context/trackers/notion";
import { createNotionRead } from "../../../../src/context/trackers/notion";
import type {
  NotionBlock,
  NotionBlockPage,
} from "../../../../src/context/trackers/notion/transport";
import { ReadAheadBudget } from "../../../../src/context/trackers/notion/read-ahead-budget";
import {
  failRead,
  type ReadResult,
} from "../../../../src/context/trackers/read-failure";
import type {
  PrimaryRead,
  TicketReference,
} from "../../../../src/context/trackers/types";
import { TicketUnreadReasons } from "../../../../src/types";

export const PAGE_ID = "c".repeat(32);
const BOARD_ID = "a".repeat(32);
const LISTS_PER_READ = 50;
const BLOCKS_PER_LIST = 100;
const DEEPEST_LIST = 8;
const MAX_CHARS = 20_000;
const DEFAULT_TIMEOUT_MS = 10_000;
/** Longer than any test: only an abort ends it. */
const HUNG_MS = 3_600_000;

export interface Node {
  readonly id: string;
  readonly type: string;
  readonly text?: string;
  readonly cells?: readonly string[];
  readonly children?: readonly Node[];
}

export interface StubNotionOptions {
  /** How long each list takes, by the block it belongs to. */
  readonly delayMs?: (blockId: string) => number;
  /** Answers in place of the tree's; `undefined` leaves the tree's answer. */
  readonly answer?: (
    blockId: string,
    asked: number,
  ) => ReadResult<NotionBlockPage> | undefined;
  /** Lists that only end when the read gives up on them. */
  readonly hung?: ReadonlySet<string>;
  readonly timeoutMs?: number;
}

function toRichText(text: string) {
  return [{ plain_text: text }];
}

function toBlock(node: Node): NotionBlock {
  const payload =
    node.cells === undefined
      ? { rich_text: toRichText(node.text ?? "") }
      : { cells: node.cells.map(toRichText) };
  return {
    id: node.id,
    type: node.type,
    hasChildren: node.children !== undefined,
    payload,
  };
}

function indexNodes(
  nodes: readonly Node[],
  index: Map<string, readonly Node[]>,
) {
  for (const node of nodes) {
    if (node.children !== undefined) {
      index.set(node.id, node.children);
      indexNodes(node.children, index);
    }
  }
}

/** Waits `ms`, or until the read gives up; true when it gave up. */
async function waitForAnswer(ms: number, signal: AbortSignal) {
  try {
    await sleep(ms, undefined, { signal });
    return false;
  } catch {
    return true;
  }
}

export interface NotionStub {
  readonly transport: NotionTransport;
  /** Every list asked for, in order, as `blockId` or `blockId@cursor`. */
  readonly asked: readonly string[];
  readonly state: {
    readonly inFlight: number;
    readonly peak: number;
    readonly givenUp: number;
  };
}

/** A Notion that holds one page, pages its lists by 100 and records what it is asked. */
export function stubNotion(
  body: readonly Node[],
  options: StubNotionOptions = {},
): NotionStub {
  const childrenById = new Map<string, readonly Node[]>([[PAGE_ID, body]]);
  indexNodes(body, childrenById);
  const asked: string[] = [];
  const state = { inFlight: 0, peak: 0, givenUp: 0 };

  function answerFromTree(
    blockId: string,
    cursor: string | undefined,
  ): ReadResult<NotionBlockPage> {
    const children = childrenById.get(blockId) ?? [];
    const start = Number(cursor ?? 0);
    const end = start + BLOCKS_PER_LIST;
    const nextCursor = end < children.length ? String(end) : undefined;
    const blocks = children.slice(start, end).map(toBlock);
    return { ok: true, value: { blocks, nextCursor } };
  }

  const refuse = async () => failRead(TicketUnreadReasons.NOT_FOUND, "unused");
  const transport: NotionTransport = {
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    readBotUser: refuse,
    getDatabase: refuse,
    getDataSource: refuse,
    queryByUniqueId: refuse,
    getPage: async (_session, id) => ({
      ok: true,
      value: { id, properties: {}, parentIds: [BOARD_ID] },
    }),
    async listBlockChildren({ signal }, blockId, cursor) {
      asked.push(cursor === undefined ? blockId : `${blockId}@${cursor}`);
      const times = asked.filter((id) => id === blockId).length;
      state.inFlight += 1;
      state.peak = Math.max(state.peak, state.inFlight);

      const isHung = options.hung?.has(blockId) === true;
      const delayMs = isHung ? HUNG_MS : (options.delayMs?.(blockId) ?? 0);
      const gaveUp = await waitForAnswer(delayMs, signal);
      state.inFlight -= 1;
      if (gaveUp) {
        state.givenUp += 1;
        return failRead(TicketUnreadReasons.TIMEOUT, "aborted");
      }
      return (
        options.answer?.(blockId, times) ?? answerFromTree(blockId, cursor)
      );
    },
  };
  return { transport, asked, state };
}

const REFERENCE: TicketReference = {
  tracker: "notion",
  key: "",
  pageId: PAGE_ID,
  databaseIds: [BOARD_ID],
  url: `https://www.notion.so/${PAGE_ID}`,
  foundIn: "description",
  closing: false,
};

export interface NotionTicketRead {
  readonly result: Awaited<ReturnType<PrimaryRead["readPrimary"]>>;
  /** Absent when the read failed. */
  readonly text: string | undefined;
  readonly logs: readonly string[];
}

export async function readTicket(
  transport: NotionTransport,
  {
    budget = new ReadAheadBudget(),
    signal = new AbortController().signal,
  }: { budget?: ReadAheadBudget; signal?: AbortSignal } = {},
): Promise<NotionTicketRead> {
  const read = createNotionRead(
    {
      env: {},
      contextSources: [{ type: "notion" }],
      credentials: { notion: { token: "synthetic" } },
    },
    transport,
    budget,
  );
  if (!read.ok) {
    throw new Error("unreachable");
  }
  const logs: string[] = [];
  const result = await read.value.readPrimary(REFERENCE, {
    log: (line) => logs.push(line),
    signal,
  });
  return { result, text: result.ok ? result.value.text : undefined, logs };
}

const PREFIXES: Record<string, string> = {
  bulleted_list_item: "- ",
  heading_2: "## ",
  to_do: "[ ] ",
};

function renderLine(node: Node): string {
  if (node.cells !== undefined) {
    return node.cells.join(" | ");
  }
  return `${PREFIXES[node.type] ?? ""}${node.text ?? ""}`;
}

export interface NotionPageText {
  readonly text: string;
  readonly lists: number;
}

/** What one list at a time, in page order, writes for a page: the text every read must equal. */
export function renderOneByOne(body: readonly Node[]): NotionPageText {
  const lines: string[] = [];
  let length = 0;
  let lists = 0;

  function visit(children: readonly Node[], depth: number): void {
    for (let start = 0; ; start += BLOCKS_PER_LIST) {
      if (lists >= LISTS_PER_READ || length >= MAX_CHARS) {
        return;
      }
      lists += 1;
      for (const node of children.slice(start, start + BLOCKS_PER_LIST)) {
        if (length >= MAX_CHARS) {
          return;
        }
        const line = renderLine(node);
        if (line !== "") {
          lines.push(`${"  ".repeat(depth)}${line}`);
          length += depth * 2 + line.length + 1;
        }
        if (node.children !== undefined && depth < DEEPEST_LIST) {
          visit(node.children, depth + 1);
        }
      }
      if (start + BLOCKS_PER_LIST >= children.length) {
        return;
      }
    }
  }

  visit(body, 0);
  return { text: lines.join("\n").slice(0, MAX_CHARS), lists };
}

/** `count` toggles, each holding one paragraph. */
export function makeSections(count: number): Node[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    type: "toggle",
    text: `Section ${index}`,
    children: [{ id: `p${index}`, type: "paragraph", text: `Detail ${index}` }],
  }));
}
