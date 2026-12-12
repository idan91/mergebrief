import { describe, expect, it } from "vitest";

import { listUnlistedCandidates, pickFocusAfterAdd } from "./utils";

const LISTED = [
  { id: "9", githubId: "900", login: "acme" },
  { id: "10", githubId: "910" },
];

const CANDIDATES = [
  { githubId: "900", login: "acme" },
  { githubId: "930", login: "widgets" },
  { githubId: "910", login: "renamed-org" },
  { githubId: "940", login: "gizmos" },
];

describe("listUnlistedCandidates", () => {
  it("leaves out every installed account the list already holds, by id", () => {
    expect(listUnlistedCandidates(CANDIDATES, LISTED)).toEqual([
      { githubId: "930", login: "widgets" },
      { githubId: "940", login: "gizmos" },
    ]);
  });

  it("offers nothing when every installed account is listed", () => {
    expect(listUnlistedCandidates(CANDIDATES.slice(0, 1), LISTED)).toEqual([]);
  });
});

describe("pickFocusAfterAdd", () => {
  const offered = [
    { githubId: "930", login: "widgets" },
    { githubId: "940", login: "gizmos" },
  ];

  it("lands on the next candidate, else nowhere", () => {
    expect(pickFocusAfterAdd(offered, "930")).toBe("940");
    expect(pickFocusAfterAdd(offered, "940")).toBeUndefined();
    expect(pickFocusAfterAdd(offered, "999")).toBeUndefined();
  });
});
