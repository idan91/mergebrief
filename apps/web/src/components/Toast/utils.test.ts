import { describe, expect, it } from "vitest";

import { NO_TOAST_LINE_HELD } from "./consts";
import { ToastLinePhases, type ToastLine, type ToastLineHold } from "./types";
import {
  endToastLineLeave,
  leaveToastLine,
  pickHeldToastLine,
  showToastLine,
} from "./utils";

const ARCHIVED: ToastLine = { message: "Archived", actionLabel: "Undo" };
const RESTORED: ToastLine = { message: "Restored", actionLabel: undefined };
const SHOWN_ARCHIVED: ToastLineHold = {
  phase: ToastLinePhases.SHOWN,
  line: ARCHIVED,
};
const LEAVING_ARCHIVED: ToastLineHold = {
  phase: ToastLinePhases.LEAVING,
  line: ARCHIVED,
};

describe("showToastLine", () => {
  it("takes the line a hidden toast comes on screen with", () => {
    expect(showToastLine(NO_TOAST_LINE_HELD, ARCHIVED)).toEqual(SHOWN_ARCHIVED);
  });

  it("keeps the line before through a blank between two lines", () => {
    expect(showToastLine(SHOWN_ARCHIVED, undefined)).toBe(SHOWN_ARCHIVED);
  });

  it("returns the same hold for the same words, so a render settles", () => {
    expect(showToastLine(SHOWN_ARCHIVED, { ...ARCHIVED })).toBe(SHOWN_ARCHIVED);
  });

  it("replaces the line with the next one that has words", () => {
    expect(showToastLine(SHOWN_ARCHIVED, RESTORED)).toEqual({
      phase: ToastLinePhases.SHOWN,
      line: RESTORED,
    });
  });

  it("brings a leaving toast back with the line it was leaving with", () => {
    expect(showToastLine(LEAVING_ARCHIVED, undefined)).toEqual(SHOWN_ARCHIVED);
  });

  it("holds no line for a toast shown before it ever had words", () => {
    expect(showToastLine(NO_TOAST_LINE_HELD, undefined)).toEqual({
      phase: ToastLinePhases.SHOWN,
      line: undefined,
    });
  });
});

describe("leaveToastLine", () => {
  it("keeps a shown line for the exit", () => {
    expect(leaveToastLine(SHOWN_ARCHIVED)).toEqual(LEAVING_ARCHIVED);
  });

  it("leaves a hidden or already leaving toast as it is", () => {
    expect(leaveToastLine(NO_TOAST_LINE_HELD)).toBe(NO_TOAST_LINE_HELD);
    expect(leaveToastLine(LEAVING_ARCHIVED)).toBe(LEAVING_ARCHIVED);
  });
});

describe("endToastLineLeave", () => {
  it("holds nothing once the exit has played", () => {
    expect(endToastLineLeave(LEAVING_ARCHIVED)).toBe(NO_TOAST_LINE_HELD);
  });

  it("leaves a toast shown again during its exit as it is", () => {
    expect(endToastLineLeave(SHOWN_ARCHIVED)).toBe(SHOWN_ARCHIVED);
  });
});

describe("pickHeldToastLine", () => {
  it("paints the held line while the live region is empty", () => {
    expect(pickHeldToastLine(SHOWN_ARCHIVED, true)).toBe(ARCHIVED);
    expect(pickHeldToastLine(LEAVING_ARCHIVED, true)).toBe(ARCHIVED);
  });

  it("paints nothing beside the live region's own words", () => {
    expect(pickHeldToastLine(SHOWN_ARCHIVED, false)).toBeUndefined();
  });

  it("paints nothing for a hidden toast", () => {
    expect(pickHeldToastLine(NO_TOAST_LINE_HELD, true)).toBeUndefined();
  });
});
