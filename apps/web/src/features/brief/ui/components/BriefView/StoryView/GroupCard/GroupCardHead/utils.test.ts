// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { revealGroupMeta } from "./utils";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  { phone: true, keyboard: true, calls: 1 },
  { phone: true, keyboard: false, calls: 0 },
  { phone: false, keyboard: true, calls: 0 },
])(
  "reveals group controls on phone=$phone, keyboard=$keyboard",
  ({ phone, keyboard, calls }) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: phone && query === MOBILE_QUERY,
    }));
    const currentTarget = document.createElement("div");
    const target = document.createElement("button");
    currentTarget.scrollIntoView = vi.fn();
    vi.spyOn(target, "matches").mockImplementation(
      (selector) => keyboard && selector === ":focus-visible",
    );

    revealGroupMeta({ currentTarget, target });

    expect(currentTarget.scrollIntoView).toHaveBeenCalledTimes(calls);
  },
);

it("keeps keyboard focus above the bar after the group window mounts", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) =>
    frames.push(next),
  );
  const currentTarget = document.createElement("div");
  const target = document.createElement("button");
  currentTarget.append(target);
  document.body.append(currentTarget);
  currentTarget.scrollIntoView = vi.fn();
  const position = vi.spyOn(currentTarget, "getBoundingClientRect");
  position
    .mockReturnValueOnce(new DOMRect(0, 760))
    .mockReturnValue(new DOMRect(0, 1100));
  target.focus();
  vi.spyOn(target, "matches").mockReturnValue(true);
  try {
    revealGroupMeta({ currentTarget, target });
    frames.shift()?.(0);
    frames.shift()?.(16);
    expect(currentTarget.scrollIntoView).toHaveBeenCalledTimes(2);

    revealGroupMeta({ currentTarget, target });
    target.blur();
    frames.shift()?.(32);
    frames.shift()?.(48);
    expect(currentTarget.scrollIntoView).toHaveBeenCalledTimes(3);
  } finally {
    currentTarget.remove();
  }
});
