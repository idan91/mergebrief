import { describe, expect, it } from "vitest";

import { isCharacterShortcut } from "./utils";

describe("isCharacterShortcut", () => {
  it.each([[["J"]], [["?"]], [["/"]], [["Shift", "J"]]])(
    "counts %j, which ends on a letter or symbol key",
    (keys) => {
      expect(isCharacterShortcut(keys)).toBe(true);
    },
  );

  it.each([[["Esc"]], [["Enter"]], [["↓"]], [["↑"]], [[]]])(
    "leaves out %j, which ends on no letter or symbol key",
    (keys) => {
      expect(isCharacterShortcut(keys)).toBe(false);
    },
  );
});
