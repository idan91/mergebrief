import type { IntentCheck, IntentItem } from "brief-core/types";
import { describe, expect, it } from "vitest";

import { countIntentItems, partitionIntentCheck } from "./utils";

const ITEM: IntentItem = {
  intent: "add the widget endpoint",
  quote: "",
  sourceUrl: "",
  groupIds: [],
  acknowledged: false,
};

const EMPTY_CHECK: IntentCheck = {
  ticketUrls: [],
  ticketTitles: [],
  specificity: "precise",
  scopeNote: "",
  accomplished: [],
  maskedFixes: [],
  deviations: [],
  statedButMissing: [],
  doneButUnstated: [],
};

describe("countIntentItems", () => {
  it("counts items across buckets, separating acknowledged deviations", () => {
    const check: IntentCheck = {
      ...EMPTY_CHECK,
      doneButUnstated: [ITEM],
      accomplished: [ITEM, ITEM],
      deviations: [ITEM, { ...ITEM, acknowledged: true }],
    };
    const partition = partitionIntentCheck(check);
    expect(countIntentItems(partition.checksOut)).toBe(3);
    expect(countIntentItems(partition.needsALook)).toBe(2);
  });

  it("counts no items on an empty side", () => {
    expect(countIntentItems([])).toBe(0);
  });
});
