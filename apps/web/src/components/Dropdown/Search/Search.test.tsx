// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  intersectionObservers,
  resetMediaQueries,
  setMediaQueryMatches,
} from "@web/test/setup";
import { Button } from "../../Button";
import { Dropdown } from "..";
import { DROPDOWN_SEARCH_PAGE_SIZE } from "../consts";
import type {
  DropdownSearchPage,
  DropdownSearchRequest,
  FetchDropdownSearchPage,
} from "../types";
import {
  END_WATCH_AHEAD_MARGIN,
  END_WATCH_EDGE_MARGIN,
  ROW_GAP_PX,
  SEARCH_DEBOUNCE_MS,
} from "./consts";

interface Fruit {
  id: string;
  name: string;
  kind: string;
}

type FruitPage = DropdownSearchPage<Fruit>;
type FetchFruitPage = FetchDropdownSearchPage<Fruit>;

const STONE_COUNT = 4;
const ROW_PX = 36;
const ROW_STEP_PX = ROW_PX + ROW_GAP_PX;
// The first page mounts with the final row in overscan.
const VIEWPORT_PX = (DROPDOWN_SEARCH_PAGE_SIZE - 1) * ROW_STEP_PX;

function makeFruits(count: number): Fruit[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `fruit-${index + 1}`,
    name: `Fruit ${index + 1}`,
    kind: index < STONE_COUNT ? "Stone" : "Citrus",
  }));
}

function readFruitId(fruit: Fruit): string {
  return fruit.id;
}

function readFruitKind(fruit: Fruit): string {
  return fruit.kind;
}

function FruitName({ row }: { row: Fruit }) {
  return row.name;
}

function cutPage(
  fruits: readonly Fruit[],
  { text, cursor }: Pick<DropdownSearchRequest, "text" | "cursor">,
): FruitPage {
  const matches = fruits.filter((fruit) =>
    fruit.name.toLowerCase().includes(text.toLowerCase()),
  );
  const start = Number(cursor ?? 0);
  const end = start + DROPDOWN_SEARCH_PAGE_SIZE;
  const nextCursor = end < matches.length ? String(end) : undefined;
  return { rows: matches.slice(start, end), nextCursor };
}

/** A source that answers every request at once from `fruits`. */
function stubSource(fruits: readonly Fruit[]) {
  return vi.fn<FetchFruitPage>(async (request) => cutPage(fruits, request));
}

interface HeldAnswer {
  request: DropdownSearchRequest;
  answer: (page: FruitPage) => void;
  fail: () => void;
}

/** A source whose every request waits until the test answers it. */
function stubHeldSource() {
  const held: HeldAnswer[] = [];
  const fetchPage = vi.fn<FetchFruitPage>(
    (request) =>
      new Promise<FruitPage>((resolve, reject) => {
        held.push({
          request,
          answer: resolve,
          fail: () => reject(new Error("source down")),
        });
      }),
  );
  return { fetchPage, held };
}

interface SearchSetup {
  fetchPage: FetchFruitPage;
  value?: string | undefined;
  grouped?: boolean;
  sheet?: boolean;
  client?: QueryClient;
}

function buildPart(fetchPage: FetchFruitPage, grouped: boolean) {
  return (
    <Dropdown.Search
      fetchPage={fetchPage}
      getGroup={grouped ? readFruitKind : undefined}
      getValue={readFruitId}
      label="Search fruit"
      Label={FruitName}
      placeholder="Search"
      sourceKey={["fruit"]}
    />
  );
}

function makeQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapInQueryClient(
  tree: React.ReactNode,
  client: QueryClient = makeQueryClient(),
) {
  return <QueryClientProvider client={client}>{tree}</QueryClientProvider>;
}

function renderSearch({
  fetchPage,
  value,
  grouped = false,
  sheet = false,
  client,
}: SearchSetup) {
  const onValueChange = vi.fn<(value: string) => void>();
  const part = buildPart(fetchPage, grouped);
  render(
    wrapInQueryClient(
      <Dropdown value={value} onValueChange={onValueChange}>
        <Dropdown.Trigger>
          <Button variant="secondary">Fruit</Button>
        </Dropdown.Trigger>
        {sheet ? (
          <Dropdown.Content label="Fruit" sheet>
            {part}
          </Dropdown.Content>
        ) : (
          <Dropdown.Content label="Fruit">{part}</Dropdown.Content>
        )}
      </Dropdown>,
      client,
    ),
  );
  return { onValueChange };
}

function renderMultipleSearch(
  fetchPage: FetchFruitPage,
  value: readonly string[],
) {
  const onValueChange = vi.fn<(values: string[]) => void>();
  render(
    wrapInQueryClient(
      <Dropdown multiple value={value} onValueChange={onValueChange}>
        <Dropdown.Trigger>
          <Button variant="secondary">Fruit</Button>
        </Dropdown.Trigger>
        <Dropdown.Content label="Fruit">
          {buildPart(fetchPage, false)}
        </Dropdown.Content>
      </Dropdown>,
    ),
  );
  return { onValueChange };
}

async function openSearch() {
  const trigger = screen.getByRole("button", { name: "Fruit" });
  await act(async () => {
    fireEvent.click(trigger);
  });
  const input = screen.getByRole<HTMLInputElement>("combobox");
  return { trigger, input };
}

async function findOptions(count: number): Promise<HTMLElement[]> {
  await waitFor(() =>
    expect(screen.getAllByRole("option")).toHaveLength(count),
  );
  return screen.getAllByRole("option");
}

async function press(input: HTMLElement, key: string): Promise<void> {
  await act(async () => {
    fireEvent.keyDown(input, { key });
  });
}

async function type(input: HTMLElement, text: string): Promise<void> {
  await act(async () => {
    fireEvent.change(input, { target: { value: text } });
  });
}

/** Runs what is due now on a clock that moves only when the test moves it. */
async function flushDueTimers(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function waitOutDebounce(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
  });
}

/** jsdom lays nothing out: a test says when the row after the last is seen. */
async function showListEnd(): Promise<void> {
  const entry = { isIntersecting: true };
  await act(async () => {
    intersectionObservers
      .at(-1)
      ?.callback(
        [entry as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
  });
}

/** The list lands at `offset` with no hand on it, as when it opens on its chosen row. */
async function settleListAt(offset: number): Promise<void> {
  const viewport = screen.getByRole("listbox").parentElement;
  await act(async () => {
    fireEvent.scroll(viewport!, { target: { scrollTop: offset } });
  });
}

/** The reader wheels the list to `offset`. */
async function scrollList(offset: number): Promise<void> {
  const viewport = screen.getByRole("listbox").parentElement;
  await act(async () => {
    fireEvent.wheel(viewport!);
  });
  await settleListAt(offset);
}

async function findLoadedCount(message: string): Promise<void> {
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toBe(message),
  );
}

function readActiveText(input: HTMLElement): string | undefined {
  const id = input.getAttribute("aria-activedescendant") ?? "";
  return document.getElementById(id)?.textContent ?? undefined;
}

function readOptionTexts(): (string | null)[] {
  return screen.getAllByRole("option").map((option) => option.textContent);
}

beforeEach(() => {
  intersectionObservers.length = 0;
  setMediaQueryMatches("(prefers-reduced-motion: reduce)", true);
  // jsdom lays nothing out: the list's window is sized by these two readings.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function readHeight(this: HTMLElement) {
      return this.hasAttribute("data-index") ? ROW_PX : VIEWPORT_PX;
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetMediaQueries();
});

describe("Dropdown.Search: the panel", () => {
  it("opens with focus in a combobox over the list it filters", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { trigger, input } = await openSearch();

    expect(document.activeElement).toBe(input);
    expect(input.getAttribute("aria-label")).toBe("Search fruit");
    const list = screen.getByRole("listbox", { name: "Search fruit" });
    expect(input.getAttribute("aria-controls")).toBe(list.id);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("makes the field's whole box the label that focuses it", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { input } = await openSearch();

    const box = input.closest("label");
    expect(box?.control).toBe(input);
    expect(box?.querySelector("svg")).toBeTruthy();
  });

  it("holds the field and the list in a dialog named for the list", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    await openSearch();

    const dialog = screen.getByRole("dialog", { name: "Fruit" });
    expect(within(dialog).getByRole("combobox")).toBeTruthy();
    expect(within(dialog).getByRole("listbox")).toBeTruthy();
    expect(dialog.hasAttribute("aria-multiselectable")).toBe(false);
  });

  it("tells its trigger's users that it opens a dialog", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });

    const { trigger } = await openSearch();

    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("on a sheet, sits in the sheet's one dialog with focus in the field", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)), sheet: true });
    const { input } = await openSearch();

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Fruit" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(await findOptions(3)).toHaveLength(3);
  });

  it("leaves typed keys to the field, a space included", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { input } = await openSearch();
    await findOptions(3);

    expect(fireEvent.keyDown(input, { key: "f" })).toBe(true);
    expect(fireEvent.keyDown(input, { key: " " })).toBe(true);
  });
});

describe("Dropdown.Search: the first page", () => {
  it("shows loading rows until the first page lands", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();

    const list = screen.getByRole("listbox");
    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Loading results")).toBeTruthy();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(held[0]?.request.text).toBe("");
    expect(held[0]?.request.cursor).toBeUndefined();

    await act(async () => {
      held[0]?.answer(cutPage(makeFruits(3), { text: "", cursor: undefined }));
    });
    expect(await findOptions(3)).toHaveLength(3);
    expect(screen.queryByText("Loading results")).toBeNull();
    expect(list.hasAttribute("aria-busy")).toBe(false);
  });

  it("says a failed first page and loads it again on Retry", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();

    await act(async () => {
      held[0]?.fail();
    });
    const message = "Couldn't load the results.";
    expect(await screen.findByText(message, { selector: "p" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(message);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    await act(async () => {
      held[1]?.answer(cutPage(makeFruits(2), { text: "", cursor: undefined }));
    });
    expect(await findOptions(2)).toHaveLength(2);
    expect(screen.queryByText(message, { selector: "p" })).toBeNull();
  });

  it("ticks the chosen row and opens on it", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(6)), value: "fruit-4" });
    const { input } = await openSearch();
    const options = await findOptions(6);

    expect(options[3]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.getAttribute("aria-selected")).toBe("false");
    expect(readActiveText(input)).toBe("Fruit 4");
  });

  it("says how many rows are loaded once they are", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    await openSearch();
    await findOptions(3);

    expect(screen.getByRole("status").textContent).toBe("3 results loaded");
  });
});

describe("Dropdown.Search: typing", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("waits for a pause in typing before it asks its source", async () => {
    // The wall clock must not move the debounce edge: only this test does.
    vi.useFakeTimers();
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    await flushDueTimers();
    expect(screen.getAllByRole("option")).toHaveLength(
      DROPDOWN_SEARCH_PAGE_SIZE,
    );
    const askedBefore = fetchPage.mock.calls.length;

    await type(input, "Fruit 2");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(fetchPage).toHaveBeenCalledTimes(askedBefore);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetchPage).toHaveBeenCalledTimes(askedBefore + 1);
    expect(fetchPage.mock.lastCall?.[0].text).toBe("Fruit 2");
    await flushDueTimers();
    expect(readOptionTexts()[0]).toBe("Fruit 2");
    expect(screen.getByRole("status").textContent).toBe(
      "7 results match “Fruit 2”",
    );
  });

  it("asks at once when the field is cleared", async () => {
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    await type(input, "Fruit 2");
    await waitOutDebounce();
    await waitFor(() => expect(readOptionTexts()[0]).toBe("Fruit 2"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    });
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(readOptionTexts()[0]).toBe("Fruit 1");
  });

  it("keeps the rows on screen while the next text loads", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    const fruits = makeFruits(25);
    await act(async () => {
      held[0]?.answer(cutPage(fruits, { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);

    await type(input, "Fruit 2");
    await waitOutDebounce();
    const list = screen.getByRole("listbox");
    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(readOptionTexts()[0]).toBe("Fruit 1");
    expect(screen.queryByText("Loading results")).toBeNull();

    await act(async () => {
      held[1]?.answer(cutPage(fruits, { text: "Fruit 2", cursor: undefined }));
    });
    await waitFor(() => expect(readOptionTexts()[0]).toBe("Fruit 2"));
    expect(list.hasAttribute("aria-busy")).toBe(false);
  });

  it("keeps the old list's loading row while the next text loads", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    await act(async () => {
      held[0]?.answer(cutPage(makeFruits(25), { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    expect(screen.getByText("Loading more results")).toBeTruthy();

    await type(input, "Fruit 2");
    await waitOutDebounce();
    expect(held).toHaveLength(2);
    expect(screen.getByText("Loading more results")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("10 results loaded");
  });

  it("watches a new text's list at its edge after a scrolled one", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    const fruits = makeFruits(40);
    await act(async () => {
      held[0]?.answer(cutPage(fruits, { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    await scrollList(2 * ROW_STEP_PX);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_AHEAD_MARGIN,
    );

    await type(input, "Fruit 2");
    await waitOutDebounce();
    await act(async () => {
      held[1]?.answer(cutPage(fruits, { text: "Fruit 2", cursor: undefined }));
    });
    await waitFor(() => expect(readOptionTexts()[0]).toBe("Fruit 2"));
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_EDGE_MARGIN,
    );
    expect(intersectionObservers.at(-1)?.disconnected).toBe(false);
    expect(held).toHaveLength(2);
  });

  it("drops an answer for text the reader has typed past", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    const fruits = makeFruits(25);
    await act(async () => {
      held[0]?.answer(cutPage(fruits, { text: "", cursor: undefined }));
    });
    await type(input, "Fruit 1");
    await waitOutDebounce();
    await type(input, "Fruit 2");
    await waitOutDebounce();

    expect(held[1]?.request.signal.aborted).toBe(true);
    await act(async () => {
      held[2]?.answer(cutPage(fruits, { text: "Fruit 2", cursor: undefined }));
    });
    await act(async () => {
      held[1]?.answer(cutPage(fruits, { text: "Fruit 1", cursor: undefined }));
    });
    await waitFor(() => expect(readOptionTexts()[0]).toBe("Fruit 2"));
    expect(readActiveText(input)).toBe("Fruit 2");
  });

  it("says when nothing matches the text", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(5)) });
    const { input } = await openSearch();
    await findOptions(5);

    await type(input, "quince");
    await waitOutDebounce();
    const message = "No results match “quince”.";
    expect(await screen.findByText(message, { selector: "p" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(message);
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("chooses nothing on Enter while the typed text is unanswered", async () => {
    // The wall clock must not end the debounce before Enter: only this test does.
    vi.useFakeTimers();
    const { onValueChange } = renderSearch({
      fetchPage: stubSource(makeFruits(5)),
    });
    const { input } = await openSearch();
    await flushDueTimers();
    expect(screen.getAllByRole("option")).toHaveLength(5);

    await type(input, "Fruit 4");
    await press(input, "Enter");
    expect(onValueChange).not.toHaveBeenCalled();

    await waitOutDebounce();
    await flushDueTimers();
    expect(readOptionTexts()).toEqual(["Fruit 4"]);
    await press(input, "Enter");
    expect(onValueChange).toHaveBeenCalledWith("fruit-4");
  });

  it("drops the groups once the field holds text", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(6)), grouped: true });
    const { input } = await openSearch();
    await findOptions(6);
    expect(screen.getAllByRole("group")).toHaveLength(2);

    await type(input, "Fruit");
    await waitOutDebounce();
    await waitFor(() => expect(screen.queryAllByRole("group")).toHaveLength(0));
    expect(screen.getAllByRole("option")).toHaveLength(6);
  });
});

describe("Dropdown.Search: the keys", () => {
  it("moves the active row with the arrows and keeps focus in the field", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { input } = await openSearch();
    await findOptions(3);
    expect(readActiveText(input)).toBe("Fruit 1");

    await press(input, "ArrowDown");
    expect(readActiveText(input)).toBe("Fruit 2");
    await press(input, "ArrowUp");
    await press(input, "ArrowUp");
    expect(readActiveText(input)).toBe("Fruit 3");
    await press(input, "ArrowDown");
    expect(readActiveText(input)).toBe("Fruit 1");
    expect(document.activeElement).toBe(input);
  });

  it("stays on the last loaded row and asks for the next page", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    const fruits = makeFruits(25);
    await act(async () => {
      held[0]?.answer(cutPage(fruits, { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    await press(input, "End");
    expect(readActiveText(input)).toBe("Fruit 10");

    await press(input, "ArrowDown");
    expect(readActiveText(input)).toBe("Fruit 10");
    expect(held).toHaveLength(2);
    expect(held[1]?.request.cursor).toBe(String(DROPDOWN_SEARCH_PAGE_SIZE));

    await press(input, "ArrowDown");
    expect(readActiveText(input)).toBe("Fruit 10");
    expect(held).toHaveLength(2);

    await act(async () => {
      held[1]?.answer(
        cutPage(fruits, {
          text: "",
          cursor: String(DROPDOWN_SEARCH_PAGE_SIZE),
        }),
      );
    });
    await findLoadedCount("20 results loaded");
    await press(input, "ArrowDown");
    expect(readActiveText(input)).toBe("Fruit 11");
  });

  it("stays on the first row on ArrowUp while more rows may load", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(25)) });
    const { input } = await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);

    await press(input, "ArrowUp");
    expect(readActiveText(input)).toBe("Fruit 1");
  });

  it("jumps to the first and last loaded row on Home and End", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(5)) });
    const { input } = await openSearch();
    await findOptions(5);

    await press(input, "End");
    expect(readActiveText(input)).toBe("Fruit 5");
    await press(input, "Home");
    expect(readActiveText(input)).toBe("Fruit 1");
  });

  it("leaves Home and End to the caret once the field holds text", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(5)) });
    const { input } = await openSearch();
    await findOptions(5);
    await type(input, "Fruit");

    expect(fireEvent.keyDown(input, { key: "End" })).toBe(true);
    expect(readActiveText(input)).toBe("Fruit 1");
  });

  it("chooses the active row on Enter and returns focus to the trigger", async () => {
    const { onValueChange } = renderSearch({
      fetchPage: stubSource(makeFruits(3)),
    });
    const { trigger, input } = await openSearch();
    await findOptions(3);

    await press(input, "ArrowDown");
    await press(input, "Enter");
    expect(onValueChange).toHaveBeenCalledWith("fruit-2");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { trigger, input } = await openSearch();
    await findOptions(3);

    await press(input, "Escape");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("makes the row under the pointer active and chooses it on a press", async () => {
    const { onValueChange } = renderSearch({
      fetchPage: stubSource(makeFruits(3)),
    });
    const { input } = await openSearch();
    const options = await findOptions(3);

    await act(async () => {
      fireEvent.pointerMove(options[2]!);
    });
    expect(readActiveText(input)).toBe("Fruit 3");
    expect(fireEvent.mouseDown(options[2]!)).toBe(false);
    await act(async () => {
      fireEvent.click(options[2]!);
    });
    expect(onValueChange).toHaveBeenCalledWith("fruit-3");
  });

  it("keeps focus in the field on a press on a group's header", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(6)), grouped: true });
    const { input } = await openSearch();
    await findOptions(6);
    const stone = screen.getByRole("group", { name: "Stone" });

    expect(fireEvent.mouseDown(within(stone).getByText("Stone"))).toBe(false);
    expect(fireEvent.mouseDown(input)).toBe(true);
  });

  it("keeps focus in the field on a press on the status line", async () => {
    renderSearch({ fetchPage: stubSource([]) });
    await openSearch();

    const empty = await screen.findByText("No results.", { selector: "p" });

    expect(fireEvent.mouseDown(empty)).toBe(false);
  });

  it("keeps focus in the field on a press on a loading row", async () => {
    const { fetchPage } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();

    expect(fireEvent.mouseDown(screen.getByText("Loading results"))).toBe(
      false,
    );
  });

  it("leaves the active row alone while a finger moves over the rows", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    const { input } = await openSearch();
    const options = await findOptions(3);

    await act(async () => {
      fireEvent.pointerMove(options[2]!, { pointerType: "touch" });
    });
    expect(readActiveText(input)).toBe("Fruit 1");
  });

  it("toggles a value and stays open where many may be chosen", async () => {
    const { onValueChange } = renderMultipleSearch(stubSource(makeFruits(3)), [
      "fruit-1",
    ]);
    const { input } = await openSearch();
    await findOptions(3);
    const list = screen.getByRole("listbox");
    expect(list.getAttribute("aria-multiselectable")).toBe("true");

    await press(input, "ArrowDown");
    await press(input, "Enter");
    expect(onValueChange).toHaveBeenCalledWith(["fruit-1", "fruit-2"]);
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(document.activeElement).toBe(input);
  });
});

describe("Dropdown.Search: pages and groups", () => {
  it("asks for the next page once the row after the last is seen", async () => {
    const fetchPage = stubSource(makeFruits(15));
    renderSearch({ fetchPage });
    await openSearch();
    const options = await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(options[0]?.getAttribute("aria-setsize")).toBe("-1");

    await showListEnd();
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
    expect(fetchPage.mock.lastCall?.[0].cursor).toBe(
      String(DROPDOWN_SEARCH_PAGE_SIZE),
    );
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("15 results loaded"),
    );
  });

  it("asks once for a page that is on its way", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();
    await act(async () => {
      held[0]?.answer(cutPage(makeFruits(25), { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);

    await showListEnd();
    await showListEnd();
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Loading more results")).toBeTruthy();
  });

  it("watches the end afresh once a page has landed", async () => {
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage });
    await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    const watchesAtOpen = intersectionObservers.length;

    await showListEnd();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("20 results loaded"),
    );
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(intersectionObservers).toHaveLength(watchesAtOpen + 1);
    expect(intersectionObservers.at(-2)?.disconnected).toBe(true);

    await showListEnd();
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("25 results loaded"),
    );
    expect(intersectionObservers.at(-1)?.disconnected).toBe(true);
  });

  it("watches the list's edge alone until the reader scrolls", async () => {
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage });
    await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_EDGE_MARGIN,
    );

    await scrollList(2 * ROW_STEP_PX);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_AHEAD_MARGIN,
    );
    expect(intersectionObservers.at(-2)?.disconnected).toBe(true);
    expect(fetchPage).toHaveBeenCalledTimes(1);

    await showListEnd();
    await findLoadedCount("20 results loaded");
    expect(fetchPage).toHaveBeenCalledTimes(2);

    await scrollList(0);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_EDGE_MARGIN,
    );
  });

  it("watches the edge alone when it opens scrolled to its chosen row", async () => {
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage, value: "fruit-9" });
    await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);

    await settleListAt(ROW_STEP_PX);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_EDGE_MARGIN,
    );
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("looks ahead once the keys have moved the list", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(25)) });
    const { input } = await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);

    await press(input, "ArrowDown");
    await settleListAt(ROW_STEP_PX);
    expect(intersectionObservers.at(-1)?.rootMargin).toBe(
      END_WATCH_AHEAD_MARGIN,
    );
  });

  it("watches the end again once a refetch has settled", async () => {
    const { fetchPage, held } = stubHeldSource();
    const client = makeQueryClient();
    renderSearch({ fetchPage, client });
    await openSearch();
    const firstPage = cutPage(makeFruits(25), { text: "", cursor: undefined });
    await act(async () => {
      held[0]?.answer(firstPage);
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    const watches = intersectionObservers.length;

    await act(async () => {
      void client.invalidateQueries({ queryKey: ["fruit"] });
    });
    await waitFor(() => expect(held).toHaveLength(2));
    expect(intersectionObservers.at(-1)?.disconnected).toBe(true);

    await act(async () => {
      held[1]?.answer(firstPage);
    });
    await waitFor(() =>
      expect(intersectionObservers).toHaveLength(watches + 1),
    );
    expect(intersectionObservers.at(-1)?.disconnected).toBe(false);

    await showListEnd();
    await waitFor(() => expect(held).toHaveLength(3));
    expect(held[2]?.request.cursor).toBe(String(DROPDOWN_SEARCH_PAGE_SIZE));
  });

  it("asks nothing more when reopened with its pages loaded", async () => {
    const fetchPage = stubSource(makeFruits(25));
    renderSearch({ fetchPage });
    const { input } = await openSearch();
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    await showListEnd();
    await findLoadedCount("20 results loaded");

    await press(input, "Escape");
    expect(screen.queryByRole("combobox")).toBeNull();
    await openSearch();
    await findLoadedCount("20 results loaded");
    await act(async () => {});
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("loads again when the caller invalidates its source key", async () => {
    const fetchPage = stubSource(makeFruits(3));
    const client = makeQueryClient();
    renderSearch({ fetchPage, client });
    await openSearch();
    await findOptions(3);

    await act(async () => {
      await client.invalidateQueries({ queryKey: ["fruit"] });
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("offers a retry under the rows when the next page fails", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();
    const fruits = makeFruits(25);
    await act(async () => {
      held[0]?.answer(cutPage(fruits, { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    await showListEnd();
    await waitFor(() => expect(held).toHaveLength(2));

    await act(async () => {
      held[1]?.fail();
    });
    const message = "Couldn't load more results.";
    expect(await screen.findByText(message, { selector: "p" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(message);
    expect(screen.getByText("Fruit 3")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(held).toHaveLength(3);
    expect(held[2]?.request.cursor).toBe(String(DROPDOWN_SEARCH_PAGE_SIZE));
    await act(async () => {
      held[2]?.answer(
        cutPage(fruits, {
          text: "",
          cursor: String(DROPDOWN_SEARCH_PAGE_SIZE),
        }),
      );
    });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("20 results loaded"),
    );
    expect(screen.queryByText(message)).toBeNull();
  });

  it("shows the next page loading while its retry is out", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();
    await act(async () => {
      held[0]?.answer(cutPage(makeFruits(25), { text: "", cursor: undefined }));
    });
    await findOptions(DROPDOWN_SEARCH_PAGE_SIZE);
    await showListEnd();
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => {
      held[1]?.fail();
    });
    const message = "Couldn't load more results.";
    await screen.findByText(message, { selector: "p" });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(held).toHaveLength(3);
    await waitFor(() => {
      expect(screen.getByText("Loading more results")).toBeTruthy();
    });
    expect(screen.queryByText(message, { selector: "p" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("shows the first page loading while its retry is out", async () => {
    const { fetchPage, held } = stubHeldSource();
    renderSearch({ fetchPage });
    await openSearch();
    await act(async () => {
      held[0]?.fail();
    });
    const message = "Couldn't load the results.";
    await screen.findByText(message, { selector: "p" });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(held).toHaveLength(2);
    await waitFor(() => {
      expect(screen.getByText("Loading results")).toBeTruthy();
    });
    expect(screen.queryByText(message, { selector: "p" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("counts a complete list's rows for assistive technology", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(3)) });
    await openSearch();
    const options = await findOptions(3);

    expect(options[2]?.getAttribute("aria-setsize")).toBe("3");
    expect(options[2]?.getAttribute("aria-posinset")).toBe("3");
  });

  it("names each group to assistive technology while the field is empty", async () => {
    renderSearch({ fetchPage: stubSource(makeFruits(6)), grouped: true });
    const { input } = await openSearch();
    await findOptions(6);

    const stone = screen.getByRole("group", { name: "Stone" });
    const citrus = screen.getByRole("group", { name: "Citrus" });
    expect(within(stone).getAllByRole("option")).toHaveLength(STONE_COUNT);
    expect(within(citrus).getAllByRole("option")).toHaveLength(2);
    expect(
      within(stone).getByText("Stone").closest("[aria-hidden]"),
    ).toBeTruthy();
    expect(readActiveText(input)).toBe("Fruit 1");
  });
});
