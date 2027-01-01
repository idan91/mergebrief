// @vitest-environment jsdom
// The cadence of the PR meta read, counted in requests over fake time.
import { focusManager } from "@tanstack/react-query";
import { act } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderInRouter } from "../../../../test/router";
import { stubQueryClient } from "../../test-utils";
import { usePrBriefPage } from "./index";

const PAGE = { repoId: "424242", prNumber: 7 };
const META_PATH = `/api/repos/${PAGE.repoId}/pulls/${String(PAGE.prNumber)}`;
const UPDATED_AT = "2026-09-20T10:05:00Z";
const EIGHT_SECONDS_MS = 8_000;
const ONE_MINUTE_MS = 60_000;
const POLL_STEP_MS = 1_000;

const RUNNING = { status: "running", phase: "generating" };
const SETTLED_OWN_DRAFT = {
  generation: { status: "succeeded" },
  briefAvailable: true,
  draft: true,
  viewerIsAuthor: true,
};

type MetaReply = () => Promise<Response>;

function makeMetaReply(overrides: Record<string, unknown>): MetaReply {
  const { generation, ...pull } = overrides;
  const body = {
    ...PAGE,
    repoSlug: "o/r",
    title: "t",
    state: "open",
    baseSha: "base-1",
    headSha: "head-1",
    briefAvailable: false,
    draft: false,
    viewerIsAuthor: false,
    viewerCanResolve: false,
    appInstalled: true,
    behind: false,
    updatedAt: UPDATED_AT,
    ...pull,
    generation: {
      phase: null,
      attempts: 1,
      errorCode: null,
      errorParams: null,
      updatedAt: UPDATED_AT,
      ...(generation as object),
    },
  };
  return () => Promise.resolve(new Response(JSON.stringify(body)));
}

function answerUnavailable(): Promise<Response> {
  const body = JSON.stringify({ error: "down", code: "github-unavailable" });
  return Promise.resolve(new Response(body, { status: 502 }));
}

function dropConnection(): Promise<Response> {
  return Promise.reject(new TypeError("Failed to fetch"));
}

let metaReply: MetaReply;
let metaReads: number;

function answerPage(input: RequestInfo | URL): Promise<Response> {
  const href = input instanceof Request ? input.url : String(input);
  if (new URL(href, "http://localhost").pathname !== META_PATH) {
    return new Promise<Response>(() => undefined);
  }
  metaReads += 1;
  return metaReply();
}

const navigate = vi.fn();

function PageProbe(): null {
  usePrBriefPage({ ...PAGE, search: {}, navigate });
  return null;
}

async function openPage(reply: MetaReply): Promise<void> {
  metaReply = reply;
  await act(async () => {
    await renderInRouter(
      <Suspense>
        <PageProbe />
      </Suspense>,
      stubQueryClient(),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function countReadsOver(durationMs: number): Promise<number> {
  const before = metaReads;
  await act(() => vi.advanceTimersByTimeAsync(durationMs));
  return metaReads - before;
}

/** Steps the clock to the next PR meta read and answers when it was sent. */
async function waitForNextRead(): Promise<number> {
  while ((await countReadsOver(POLL_STEP_MS)) === 0) {
    // Nothing was sent in this step.
  }
  return Date.now();
}

beforeEach(() => {
  metaReads = 0;
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(answerPage));
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("usePrBriefPage meta reads", () => {
  it("reads once a second while the head's brief is being written", async () => {
    await openPage(makeMetaReply({ generation: RUNNING }));

    expect(await countReadsOver(EIGHT_SECONDS_MS)).toBe(8);
  });

  it.each([
    ["a queued head", { generation: { status: "pending" } }],
    [
      "a stored brief whose comparisons still run",
      { generation: RUNNING, briefAvailable: true },
    ],
  ])("reads every four seconds for %s", async (_label, overrides) => {
    await openPage(makeMetaReply(overrides));

    expect(await countReadsOver(EIGHT_SECONDS_MS)).toBe(2);
  });

  it("reads the viewer's own settled draft every thirty seconds", async () => {
    await openPage(makeMetaReply(SETTLED_OWN_DRAFT));

    expect(await countReadsOver(ONE_MINUTE_MS)).toBe(2);
  });

  it("reads the viewer's own settled draft at once when the tab shows again", async () => {
    await openPage(makeMetaReply(SETTLED_OWN_DRAFT));
    focusManager.setFocused(false);
    await countReadsOver(EIGHT_SECONDS_MS);

    focusManager.setFocused(true);

    expect(await countReadsOver(0)).toBe(1);
  });

  it("reads nothing while the tab is hidden", async () => {
    await openPage(makeMetaReply({ generation: RUNNING }));

    focusManager.setFocused(false);

    expect(await countReadsOver(EIGHT_SECONDS_MS)).toBe(0);
  });

  it.each([
    ["the head's brief is being written", { generation: RUNNING }],
    ["the head is queued", { generation: { status: "pending" } }],
  ])("backs off an outage at one pace while %s", async (_label, overrides) => {
    await openPage(makeMetaReply(overrides));
    metaReply = answerUnavailable;
    const firstFailure = await waitForNextRead();

    const gaps: number[] = [];
    let last = firstFailure;
    for (let retry = 0; retry < 5; retry += 1) {
      const next = await waitForNextRead();
      gaps.push(next - last);
      last = next;
    }

    expect(gaps).toEqual([8_000, 12_000, 24_000, 48_000, 96_000]);
  });

  it("retries a dropped connection every four seconds, then returns to one", async () => {
    const running = makeMetaReply({ generation: RUNNING });
    await openPage(running);
    metaReply = dropConnection;
    await countReadsOver(1_000);

    expect(await countReadsOver(EIGHT_SECONDS_MS)).toBe(2);

    metaReply = running;
    await countReadsOver(4_000);
    expect(await countReadsOver(EIGHT_SECONDS_MS)).toBe(8);
  });
});
