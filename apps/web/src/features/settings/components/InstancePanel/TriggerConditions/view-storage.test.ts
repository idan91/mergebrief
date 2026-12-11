// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { TriggerViews } from "../../../types";
import {
  TRIGGER_VIEW_STORAGE_KEY,
  readServerTriggerView,
  readStoredTriggerView,
  subscribeStoredTriggerView,
  writeStoredTriggerView,
} from "./view-storage";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("the stored trigger conditions view", () => {
  it("reads nothing until a view is chosen", () => {
    expect(readStoredTriggerView()).toBeUndefined();
    expect(readServerTriggerView()).toBeUndefined();
  });

  it("reads back the view it wrote", () => {
    writeStoredTriggerView(TriggerViews.FLOW);

    expect(readStoredTriggerView()).toBe("flow");
  });

  it("reads a value it does not know as no choice", () => {
    window.localStorage.setItem(TRIGGER_VIEW_STORAGE_KEY, '"board"');
    expect(readStoredTriggerView()).toBeUndefined();

    window.localStorage.setItem(TRIGGER_VIEW_STORAGE_KEY, "flow");
    expect(readStoredTriggerView()).toBeUndefined();
  });

  it("reads no choice and still wakes listeners when storage is denied", () => {
    const denied = (): never => {
      throw new Error("denied");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
    const listener = vi.fn();
    const unsubscribe = subscribeStoredTriggerView(listener);

    writeStoredTriggerView(TriggerViews.FLOW);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(readStoredTriggerView()).toBeUndefined();
    unsubscribe();
  });

  it("stops waking a listener that left", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeStoredTriggerView(listener);
    unsubscribe();

    writeStoredTriggerView(TriggerViews.LIST);

    expect(listener).not.toHaveBeenCalled();
  });
});
