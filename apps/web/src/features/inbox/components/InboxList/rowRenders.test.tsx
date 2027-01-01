// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { InboxLayouts, InboxSorts } from "types/inbox";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderInRouter } from "../../../../test/router";
import { makeInboxItem } from "../../test-utils";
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

async function renderFourRows(): Promise<void> {
  await renderInRouter(
    <InboxList
      items={[
        makeInboxItem({ prNumber: 1 }),
        makeInboxItem({ prNumber: 2 }),
        makeInboxItem({ prNumber: 3 }),
        makeInboxItem({ prNumber: 4 }),
      ]}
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
