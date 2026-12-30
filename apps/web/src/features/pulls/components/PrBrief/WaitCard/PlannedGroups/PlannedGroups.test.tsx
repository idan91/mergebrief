// @vitest-environment jsdom
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { WaitReasons, type GenerationPartsView } from "contract";
import { PrStates } from "types";
import { GenerationPhases } from "types/generations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LinkButton } from "@web/components/LinkButton";
import { I18nProvider } from "@web/i18n/I18nProvider";
import type * as ApiFetchModule from "@web/data/apiFetch";

vi.mock("@web/data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "@web/data/apiFetch";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { stubQueryClient } from "../../../../test-utils";
import { WaitCard, type WaitCardProps } from "..";
import { landDiff, WAIT_SPAN } from "../test-utils";

const apiFetchMock = vi.mocked(apiFetch);

const HEADING = "What the brief will cover";
const NOTE = "The brief is still being written, so these groups may change.";
const FIRST_ATTEMPT = "2026-10-28T09:12:00.000Z";
const SECOND_ATTEMPT = "2026-10-28T09:20:00.000Z";
const NEXT_SPAN = { base: WAIT_SPAN.base, head: "head5678" };
const PLANNED: GenerationPartsView = { done: 1, total: 4 };

function makeGroups(count: number, prefix = "Group") {
  return Array.from({ length: count }, (_, index) => ({
    id: `g${index + 1}`,
    title: `${prefix} ${index + 1}`,
    summary: `What ${prefix} ${index + 1} does`,
  }));
}

/** Every planned-groups read answers `body`; a body is read once. */
function answerGroups(body: object, status = 200): void {
  apiFetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
}

function listGroupReads(): string[] {
  return apiFetchMock.mock.calls
    .map(([url]) => url)
    .filter((url) => url.includes("/planned-groups"));
}

function makePage(client: QueryClient, overrides: Partial<WaitCardProps> = {}) {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <WaitCard
          parts={PLANNED}
          phase="generating"
          prNumber={7}
          repoId="42"
          rerun={{ prState: PrStates.OPEN, appInstalled: true }}
          span={WAIT_SPAN}
          startedAt={FIRST_ATTEMPT}
          status="running"
          {...overrides}
        />
      </I18nProvider>
    </QueryClientProvider>
  );
}

function readTitles(): (string | null)[] {
  const section = screen.getByRole("region", { name: HEADING });
  return within(section)
    .getAllByRole("heading", { level: 3 })
    .map((title) => title.textContent);
}

/** The page's markup, without the mark the pinned bar gets once it is first read. */
function readMarkup(page: HTMLElement): string {
  return page.innerHTML.replace(' data-motion="on"', "");
}

/** Opens the groups the reader is offered. */
async function openGroups(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: /^Show \d/ }));
  return screen.getByRole("region", { name: HEADING });
}

/** Lets a read that would draw something land before a test says nothing drew. */
async function settleReads(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

describe("PlannedGroups", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = stubQueryClient();
    landDiff(client, WAIT_SPAN, "");
    landDiff(client, NEXT_SPAN, "");
  });

  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  it("adds only its control until the reader opens the groups", async () => {
    answerGroups({ groups: makeGroups(12) });
    const view = render(makePage(client));
    const before = readMarkup(view.container);

    const toggle = await screen.findByRole("button", {
      name: "Show 12 groups",
    });

    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(HEADING)).toBeNull();
    toggle.remove();
    expect(readMarkup(view.container)).toBe(before);
  });

  it("lists every group in the order sent, marked as still open", async () => {
    answerGroups({ groups: makeGroups(12) });
    render(makePage(client));

    const section = await openGroups();

    expect(within(section).getByText(NOTE)).toBeTruthy();
    expect(readTitles()).toEqual(makeGroups(12).map(({ title }) => title));
    expect(screen.getByText("What Group 2 does")).toBeTruthy();
    expect(within(section).queryByRole("link")).toBeNull();
    expect(within(section).queryByRole("button")).toBeNull();
    expect(listGroupReads()).toEqual([
      `/api/repos/42/pulls/7/planned-groups?head=${WAIT_SPAN.head}`,
    ]);
  });

  it("closes from the control that opened it, which keeps focus", async () => {
    answerGroups({ groups: makeGroups(2) });
    render(makePage(client));
    const section = await openGroups();

    const toggle = screen.getByRole("button", { name: "Hide groups" });
    toggle.focus();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-controls")).toBe(section.id);
    fireEvent.click(toggle);

    expect(screen.queryByText(HEADING)).toBeNull();
    expect(document.activeElement?.textContent).toBe("Show 2 groups");
  });

  it("stays out of every live region", async () => {
    answerGroups({ groups: makeGroups(2) });
    render(makePage(client));

    const section = await openGroups();
    const toggle = screen.getByRole("button", { name: "Hide groups" });

    for (const part of [section, toggle]) {
      expect(part.closest("[aria-live], [role=status]")).toBeNull();
      expect(part.querySelector("[aria-live], [role=status]")).toBeNull();
    }
  });

  it("reads once while the finished parts count up", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(makePage(client));
    await openGroups();

    for (const done of [2, 3, 4]) {
      view.rerender(makePage(client, { parts: { done, total: 4 } }));
      await settleReads();
    }

    expect(listGroupReads()).toHaveLength(1);
  });

  it("keeps the groups while the brief waits for its explanation", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(makePage(client));
    await openGroups();

    answerGroups({});
    view.rerender(
      makePage(client, {
        explainsEveryBrief: true,
        parts: { done: 4, total: 4 },
        phase: GenerationPhases.EXPLAINING,
      }),
    );
    await settleReads();

    expect(readTitles()).toEqual(["Group 1", "Group 2"]);
    expect(listGroupReads()).toHaveLength(1);
  });

  it.each<[string, Partial<WaitCardProps>]>([
    ["the run is queued", { status: "pending", parts: undefined }],
    ["no parts are planned", { parts: undefined }],
    ["the span is unknown", { span: undefined }],
    [
      "the run is stalled",
      { status: "pending", waitReason: WaitReasons.STALLED },
    ],
  ])("reads nothing while %s", async (_, overrides) => {
    answerGroups({ groups: makeGroups(2) });
    render(makePage(client, overrides));
    await settleReads();

    expect(listGroupReads()).toEqual([]);
    expect(screen.queryByRole("button", { name: /groups/ })).toBeNull();
  });

  it.each<[string, object, number]>([
    ["an older server's 404", { error: "not found" }, 404],
    ["a server fault", { error: "internal" }, 500],
    ["a malformed body", { groups: [{ id: "g1" }] }, 200],
    ["an answer with no groups", {}, 200],
    ["an empty list", { groups: [] }, 200],
  ])("leaves the page as it was on %s", async (_, body, status) => {
    answerGroups(body, status);
    const view = render(makePage(client));
    const before = readMarkup(view.container);

    await waitFor(() => {
      expect(listGroupReads()).toHaveLength(1);
    });
    await settleReads();

    expect(readMarkup(view.container)).toBe(before);
  });

  it("leaves the page as it was when the connection drops", async () => {
    apiFetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const view = render(makePage(client));
    const before = readMarkup(view.container);
    await settleReads();

    expect(listGroupReads()).toHaveLength(1);
    expect(readMarkup(view.container)).toBe(before);
  });

  it("keeps the groups through a retry, then shows what it planned", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(makePage(client));
    await openGroups();

    answerGroups({ groups: makeGroups(3, "Replanned") });
    view.rerender(
      makePage(client, { parts: undefined, startedAt: SECOND_ATTEMPT }),
    );
    await settleReads();
    expect(readTitles()).toEqual(["Group 1", "Group 2"]);
    expect(listGroupReads()).toHaveLength(1);

    view.rerender(makePage(client, { startedAt: SECOND_ATTEMPT }));

    await screen.findByText("Replanned 3");
    expect(readTitles()).toHaveLength(3);
    expect(listGroupReads()).toHaveLength(2);
  });

  it("drops the groups at once when a new push replaces the head", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(makePage(client));
    await openGroups();

    const nextPush = { span: NEXT_SPAN, startedAt: SECOND_ATTEMPT };
    view.rerender(makePage(client, { ...nextPush, parts: undefined }));

    expect(screen.queryByText(HEADING)).toBeNull();
    expect(screen.queryByRole("button", { name: /groups/ })).toBeNull();
  });

  it.each<[string, Partial<WaitCardProps>]>([
    [
      "a new push replaces the head",
      { span: NEXT_SPAN, startedAt: SECOND_ATTEMPT, parts: undefined },
    ],
    ["a retry plans no groups", { startedAt: SECOND_ATTEMPT }],
    ["the run stalls", { status: "pending", waitReason: WaitReasons.STALLED }],
  ])(
    "hands focus to the page's main region, without scrolling, when %s",
    async (_, overrides) => {
      answerGroups({ groups: makeGroups(2) });
      const view = render(makePage(client));
      await openGroups();
      screen.getByRole("button", { name: "Hide groups" }).focus();
      const main = screen.getByRole("main");
      const focusMain = vi.spyOn(main, "focus");

      answerGroups({});
      view.rerender(makePage(client, overrides));

      await waitFor(() => {
        expect(screen.queryByRole("button", { name: /groups/ })).toBeNull();
      });
      expect(document.activeElement?.id).toBe(MAIN_CONTENT_ID);
      expect(focusMain).toHaveBeenCalledExactlyOnceWith({
        preventScroll: true,
      });
    },
  );

  it("leaves focus held elsewhere where it is when the groups leave", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(
      <>
        <LinkButton>Elsewhere</LinkButton>
        {makePage(client)}
      </>,
    );
    await openGroups();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();

    view.rerender(
      <>
        <LinkButton>Elsewhere</LinkButton>
        {makePage(client, { span: NEXT_SPAN, parts: undefined })}
      </>,
    );

    expect(screen.queryByRole("button", { name: /groups/ })).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("offers a new head's groups closed", async () => {
    answerGroups({ groups: makeGroups(2) });
    const view = render(makePage(client));
    await openGroups();

    answerGroups({ groups: makeGroups(3) });
    view.rerender(
      makePage(client, { span: NEXT_SPAN, startedAt: SECOND_ATTEMPT }),
    );

    await screen.findByRole("button", { name: "Show 3 groups" });
    expect(screen.queryByText(HEADING)).toBeNull();
  });
});
