// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { InboxLayouts, InboxSorts } from "types/inbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderInRouter } from "../../../../test/router";
import { makeInboxItem } from "../../test-utils";
import { InboxList } from ".";
import { describeRow } from "./InboxRow/utils";

// A row describes itself once a render, so the calls are the rows that rendered.
vi.mock("./InboxRow/utils", { spy: true });

const RENDERED_AT = "2026-09-20T12:00:00Z";
const A_MINUTE_ON = "2026-09-20T12:01:00Z";
const NINE_MINUTES_BEFORE = "2026-09-20T11:50:30Z";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(RENDERED_AT));
  vi.stubGlobal("fetch", vi.fn<typeof fetch>());
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true, addEventListener: vi.fn() })),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function readRenderedRows(): number[] {
  return vi.mocked(describeRow).mock.calls.map(([, item]) => item.prNumber);
}

function forgetRenderedRows(): void {
  vi.mocked(describeRow).mockClear();
}

async function renderFourRows(): Promise<void> {
  await renderInRouter(
    <InboxList
      items={[
        makeInboxItem({ prNumber: 1 }),
        makeInboxItem({ prNumber: 2 }),
        makeInboxItem({ prNumber: 3 }),
        makeInboxItem({ prNumber: 4, githubUpdatedAt: NINE_MINUTES_BEFORE }),
      ]}
      sort={InboxSorts.UPDATED}
      layout={InboxLayouts.MIXED}
    />,
  );
  forgetRenderedRows();
}

describe("InboxList row renders", () => {
  it("a cursor key renders the row it left and the row it reached", async () => {
    await renderFourRows();
    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });
    forgetRenderedRows();

    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });

    const rendered = readRenderedRows();
    expect(new Set(rendered)).toEqual(new Set([1, 2]));
    expect(rendered.length).toBe(2);
  });

  it("the first tick renders the ticked row alone", async () => {
    await renderFourRows();
    const [, firstBox] = screen.getAllByRole("checkbox");

    act(() => {
      fireEvent.click(firstBox!);
    });

    expect(readRenderedRows()).toEqual([1]);
  });

  it("unticking the only ticked row renders that row alone", async () => {
    await renderFourRows();
    const [, firstBox] = screen.getAllByRole("checkbox");
    act(() => {
      fireEvent.click(firstBox!);
    });
    forgetRenderedRows();

    act(() => {
      fireEvent.click(firstBox!);
    });

    expect(readRenderedRows()).toEqual([1]);
  });

  it("a tick in select mode renders the ticked row alone", async () => {
    await renderFourRows();
    const [, firstBox, secondBox] = screen.getAllByRole("checkbox");
    act(() => {
      fireEvent.click(firstBox!);
    });
    forgetRenderedRows();

    act(() => {
      fireEvent.click(secondBox!);
    });

    expect(readRenderedRows()).toEqual([2]);
  });

  it("a minute on, a render takes only the row whose age moved with it", async () => {
    await renderFourRows();
    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });
    forgetRenderedRows();
    vi.setSystemTime(new Date(A_MINUTE_ON));

    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });

    const rendered = readRenderedRows();
    expect(new Set(rendered)).toEqual(new Set([1, 2, 4]));
    expect(rendered.length).toBe(3);
    expect(screen.getByText("10m ago")).toBeTruthy();
  });
});
