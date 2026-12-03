import { describe, expect, it } from "vitest";
import { PrStates } from "types";

import { appI18n } from "../../../../../i18n/I18nProvider";
import type { RerunNoteInput } from "../failed-head";
import { selectWaitDetail, selectWaitProgress } from "./utils";

const t = appI18n.t;
const STALLED_DETAIL = "No brief is on the way for this push.";
const OPEN_INSTALLED: RerunNoteInput = {
  prState: PrStates.OPEN,
  appInstalled: true,
};

function readStalledDetail(rerun: RerunNoteInput): string | undefined {
  return selectWaitDetail(t, { span: undefined, stalled: true, rerun });
}

describe("selectWaitDetail on a stalled head", () => {
  it("names the triggers that queue an installed head's next run", () => {
    expect(readStalledDetail(OPEN_INSTALLED)).toBe(
      `${STALLED_DETAIL} A new push, a submitted review or a review request queues a new run.`,
    );
  });

  it("points a url row at a paste", () => {
    const urlRow = { ...OPEN_INSTALLED, appInstalled: false };

    expect(readStalledDetail(urlRow)).toBe(
      `${STALLED_DETAIL} Paste this pull request's URL on the home page to retry it.`,
    );
  });

  it("names no rerun on a closed PR", () => {
    const closed = { ...OPEN_INSTALLED, prState: PrStates.CLOSED };

    expect(readStalledDetail(closed)).toContain("no longer open");
  });
});

describe("selectWaitDetail while a brief is coming", () => {
  it("names the diff the wait will show while the span is unknown", () => {
    const detail = selectWaitDetail(t, {
      span: undefined,
      stalled: false,
      rerun: OPEN_INSTALLED,
    });

    expect(detail).toBe(t("pulls.wait.diffPending"));
  });

  it("says nothing once the span is known and the diff is on the page", () => {
    const detail = selectWaitDetail(t, {
      span: { base: "base1234", head: "head1234" },
      stalled: false,
      rerun: OPEN_INSTALLED,
    });

    expect(detail).toBeUndefined();
  });
});

describe("selectWaitProgress", () => {
  const STARTED_AT = "2026-10-28T09:12:00.000Z";
  const NOTHING = { parts: undefined, started: undefined };

  it("answers nothing for a pending wait or a run with no facts", () => {
    expect(
      selectWaitProgress(t, {
        status: "pending",
        parts: { done: 1, total: 2 },
        startedAt: STARTED_AT,
        locale: "en",
      }),
    ).toEqual(NOTHING);
    expect(
      selectWaitProgress(t, {
        status: "running",
        parts: undefined,
        startedAt: undefined,
        locale: "en",
      }),
    ).toEqual(NOTHING);
  });

  it("counts the parts done, or names the parts planned at zero", () => {
    const counted = selectWaitProgress(t, {
      status: "running",
      parts: { done: 23, total: 57 },
      startedAt: undefined,
      locale: "en",
    });
    const planned = selectWaitProgress(t, {
      status: "running",
      parts: { done: 0, total: 1 },
      startedAt: undefined,
      locale: "en",
    });

    expect(counted.parts).toBe("Part 23 of 57 done.");
    expect(planned.parts).toBe("Generating in 1 part.");
  });

  it("formats the start time in the reader's locale, apart from the parts", () => {
    const progress = selectWaitProgress(t, {
      status: "running",
      parts: { done: 1, total: 2 },
      startedAt: STARTED_AT,
      locale: "en-GB",
    });

    expect(progress.started).toMatch(/^Started \d{1,2}:\d{2}\.$/);
    expect(progress.parts).toBe("Part 1 of 2 done.");
  });
});
