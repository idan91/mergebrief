// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { InboxLayouts, InboxReviewStates, InboxSorts } from "types/inbox";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderInRouter } from "../../../../test/router";
import type { InboxItem } from "../../types";
import { InboxList } from ".";
import type * as RowUtilsModule from "./InboxRow/utils";

const renders = vi.hoisted(() => ({ rows: [] as number[] }));

// A row describes itself once a render, so the calls are the rows that rendered.
vi.mock("./InboxRow/utils", async (importOriginal) => {
  const real = await importOriginal<typeof RowUtilsModule>();
  const describeRow: typeof real.describeRow = (t, item, generation) => {
    renders.rows.push(item.prNumber);
    return real.describeRow(t, item, generation);
  };
  return { ...real, describeRow };
});

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>());
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true, addEventListener: vi.fn() })),
  );
});

function makeItem(prNumber: number): InboxItem {
  return {
    repoId: "424242",
    repoSlug: "acme/payments",
    prNumber,
    title: "Retry failed webhook deliveries",
    state: "open",
    draft: false,
    source: "installation",
    installationId: "10",
    viewerIsAuthor: false,
    viewerCanDelete: false,
    viewerCanPush: false,
    generateEveryPush: false,
    reviewState: InboxReviewStates.NEW,
    behind: false,
    unreachable: false,
    generation: { status: "succeeded", updatedAt: "2026-09-20T10:00:00Z" },
    latestBriefAt: "2026-09-20T10:00:00Z",
    githubUpdatedAt: "2026-09-20T09:00:00Z",
  };
}

async function renderFourRows(): Promise<void> {
  await renderInRouter(
    <InboxList
      items={[makeItem(1), makeItem(2), makeItem(3), makeItem(4)]}
      sort={InboxSorts.UPDATED}
      layout={InboxLayouts.MIXED}
    />,
  );
  renders.rows = [];
}

describe("InboxList row renders", () => {
  it("a cursor key renders the row it left and the row it reached", async () => {
    await renderFourRows();
    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });
    renders.rows = [];

    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });

    expect(new Set(renders.rows)).toEqual(new Set([1, 2]));
    expect(renders.rows.length).toBe(2);
  });

  it("a tick in select mode renders the ticked row alone", async () => {
    await renderFourRows();
    const [, firstBox, secondBox] = screen.getAllByRole("checkbox");
    act(() => {
      fireEvent.click(firstBox!);
    });
    renders.rows = [];

    act(() => {
      fireEvent.click(secondBox!);
    });

    expect(renders.rows).toEqual([2]);
  });
});
