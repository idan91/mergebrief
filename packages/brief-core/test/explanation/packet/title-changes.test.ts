import { expect, it } from "vitest";
import { listTitleChanges } from "../../../src/explanation/packet/title-changes";

const PLAINER = {
  title:
    "Rewrite the explanation prompt for plainer words and a shorter answer",
  summary: "The prompt now asks for sentences that say who does what.",
};
const ORDERED = {
  title: "Send the brief's change groups to the explanation request",
  summary: "The request now lists each group in page order.",
};
const RETRY = {
  title: "Settle unconfirmed review submits",
  summary: "A submit with no answer is checked again.",
};

it("finds the change group a title is about", () => {
  const title =
    "[BRIEF-1] feat: Explain Changes in Plainer Words and Fix Review Gaps";
  expect(listTitleChanges(title, [ORDERED, PLAINER, RETRY])).toEqual([1, 2]);
  expect(
    listTitleChanges("Explain changes in plainer, shorter words", [
      ORDERED,
      PLAINER,
      RETRY,
    ]),
  ).toEqual([2]);
});

it("names no group when the title says too little", () => {
  expect(listTitleChanges("fix: Review", [PLAINER, RETRY])).toEqual([]);
  expect(listTitleChanges("feat: Tidy up", [PLAINER, RETRY])).toEqual([]);
  expect(listTitleChanges("Explain plainer words", [])).toEqual([]);
});

it("reads neither the ticket nor the prefix as words", () => {
  const groups = [
    { title: "Change the ticket feature", summary: "" },
    { title: "Rename the export button", summary: "" },
  ];
  expect(
    listTitleChanges("[TICKET-1] feature(change): Export button", groups),
  ).toEqual([2]);
});
