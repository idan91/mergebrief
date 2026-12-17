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
