import { describe, expect, it, vi } from "vitest";

import { claimPageScroll, subscribePageScrollClaim } from "./page-scroll-claim";

describe("claimPageScroll", () => {
  it("ends every scroll registered to concede the page", () => {
    const concedeFirst = vi.fn();
    const concedeSecond = vi.fn();
    const removeFirst = subscribePageScrollClaim(concedeFirst);
    const removeSecond = subscribePageScrollClaim(concedeSecond);

    claimPageScroll();
    removeFirst();
    removeSecond();

    expect(concedeFirst).toHaveBeenCalledOnce();
    expect(concedeSecond).toHaveBeenCalledOnce();
  });

  it("leaves a scroll alone once its registration is removed", () => {
    const concede = vi.fn();
    const remove = subscribePageScrollClaim(concede);
    remove();

    claimPageScroll();

    expect(concede).not.toHaveBeenCalled();
  });
});
