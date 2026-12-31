import { expect, it } from "vitest";
import { splitRevisionPoint } from "./utils";

it("keeps inline code together and retains all following sentences", () => {
  expect(
    splitRevisionPoint(
      "The error reads `Failed. Try again.` now. Refresh once. Keep the draft.",
    ),
  ).toEqual({
    headline: "The error reads `Failed. Try again.` now.",
    detail: "Refresh once. Keep the draft.",
  });
});

it("keeps a decimal and a dotted path in a single headline", () => {
  const headline = "The limit for settings.json is 1.5 MB.";
  expect(splitRevisionPoint(headline)).toEqual({ headline });
});
