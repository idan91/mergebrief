import { expect, it } from "vitest";
import { splitFencedBlocks } from "./utils";

it("keeps shorter delimiters and mismatched fences inside the example", () => {
  const block = "  ````ts\r\n```\r\n~~~\r\n@decorator\r\n`````";
  const text = "Before\r\n" + block + "\r\nAfter";
  expect(splitFencedBlocks(text)).toEqual([
    { start: 0, text: "Before\r\n", fenced: false },
    { start: 8, text: block, fenced: true },
    { start: 8 + block.length, text: "\r\nAfter", fenced: false },
  ]);
});

it("keeps an unfinished fence literal through the last line", () => {
  const text = "~~~\n@decorator";
  expect(splitFencedBlocks(text)).toEqual([{ start: 0, text, fenced: true }]);
});
