import { describe, expect, it } from "vitest";
import { NotFound } from "../../shared-errors/api-error";
import { requireOwnerAndName } from "./utils";

describe("requireOwnerAndName", () => {
  it("splits a full name", () => {
    expect(requireOwnerAndName("acme/widgets")).toEqual({
      owner: "acme",
      repo: "widgets",
    });
  });

  it.each(["widgets", "acme/", "/widgets", "acme/widgets/extra"])(
    "answers not found for %s",
    (slug) => {
      expect(() => requireOwnerAndName(slug)).toThrow(NotFound);
    },
  );
});
