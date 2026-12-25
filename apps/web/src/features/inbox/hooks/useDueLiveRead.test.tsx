// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { Suspense, type ReactNode } from "react";
import { InboxLiveReads } from "types/inbox";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildInboxQueryOptions } from "../queries";
import { wireInboxPageFixture as WIRE_PAGE } from "../test-utils";
import { InboxStates, type InboxState } from "../types";
import { useDueLiveRead } from "./useDueLiveRead";

const fetchMock = vi.fn<typeof fetch>();
const STORED_PAGE = { ...WIRE_PAGE, liveReadDue: true };
const LIVE_PAGE = { ...WIRE_PAGE, total: 9 };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

async function renderInboxRead() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <Suspense>{children}</Suspense>
      </QueryClientProvider>
    );
  }
  return act(async () =>
    renderHook(
      () => {
        const inbox = useSuspenseQuery(
          buildInboxQueryOptions({}, InboxLiveReads.BACKGROUND),
        );
        useDueLiveRead(inbox);
        return inbox;
      },
      { wrapper: Wrapper },
    ),
  );
}

function readTotal(state: InboxState): number | undefined {
  return state.kind === InboxStates.READY ? state.page.total : undefined;
}

function asksForBackground(input: RequestInfo | URL): boolean {
  const url = input instanceof Request ? input.url : input.toString();
  return url.includes("background");
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("useDueLiveRead", () => {
  it("reads a marked page once more, waiting for the live read", async () => {
    fetchMock.mockImplementation(async (input) =>
      Response.json(asksForBackground(input) ? STORED_PAGE : LIVE_PAGE),
    );

    const { result } = await renderInboxRead();

    await waitFor(() => expect(readTotal(result.current.data)).toBe(9));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads an unmarked page no second time", async () => {
    fetchMock.mockImplementation(async () => Response.json(WIRE_PAGE));

    await renderInboxRead();

    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the stored rows and asks no third time when the read fails", async () => {
    fetchMock.mockImplementation(async (input) =>
      asksForBackground(input)
        ? Response.json(STORED_PAGE)
        : Response.json({ code: "github-unavailable" }, { status: 502 }),
    );

    const { result } = await renderInboxRead();

    await waitFor(() => expect(result.current.isError).toBe(true));
    await settle();
    expect(readTotal(result.current.data)).toBe(WIRE_PAGE.total);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
