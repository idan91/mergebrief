// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  DISMISSED_STORAGE_KEY,
  readDismissed,
  readServerDismissed,
  subscribeDismissed,
  writeDismissed,
} from "./storage";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

it("holds a dismissal for the browser session and wakes its readers", () => {
  const listener = vi.fn();
  const stop = subscribeDismissed(listener);
  expect(readDismissed()).toBe(false);

  writeDismissed();
  expect(readDismissed()).toBe(true);
  expect(listener).toHaveBeenCalledTimes(1);

  stop();
  window.sessionStorage.clear();
  expect(readDismissed()).toBe(false);
});

it("reads a stored value it does not know as not dismissed", () => {
  window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, "{broken");
  expect(readDismissed()).toBe(false);
});

it("leaves the line out of the server's page", () => {
  expect(readServerDismissed()).toBe(true);
});

// Last: the in-memory dismissal lasts as long as the module does.
it("keeps a dismissal on the page when storage is denied", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  writeDismissed();
  expect(readDismissed()).toBe(true);
});
