import { SaveEffects } from "types/instance-settings";
import { LinkFetchModes, type LinkFetchPolicy } from "types/link-fetch";
import { describe, expect, it } from "vitest";
import { decideLinkFetchEffect } from "../src/index";

const BUDGET = 40_000;

function stubPolicy(
  mode: LinkFetchPolicy["mode"],
  hosts: readonly string[] = [],
  maxTotalChars = BUDGET,
): LinkFetchPolicy {
  return { mode, hosts, maxTotalChars };
}

const OFF = stubPolicy(LinkFetchModes.OFF);
const PUBLIC = stubPolicy(LinkFetchModes.PUBLIC);
const DOCS = stubPolicy(LinkFetchModes.ALLOWLIST, ["docs.example.com"]);

describe("decideLinkFetchEffect", () => {
  it.each([
    ["off", OFF],
    ["an allowlist", DOCS],
  ])("calls a move from %s to public loosening", (_from, current) => {
    expect(decideLinkFetchEffect(current, PUBLIC)).toBe(SaveEffects.LOOSENING);
  });

  it("calls a move from off to an allowlist loosening", () => {
    expect(decideLinkFetchEffect(OFF, DOCS)).toBe(SaveEffects.LOOSENING);
  });

  it("calls a new host loosening", () => {
    const next = stubPolicy(LinkFetchModes.ALLOWLIST, [
      "docs.example.com",
      "wiki.example.org",
    ]);

    expect(decideLinkFetchEffect(DOCS, next)).toBe(SaveEffects.LOOSENING);
  });

  it("calls a save that removes one host and adds another loosening", () => {
    const next = stubPolicy(LinkFetchModes.ALLOWLIST, ["wiki.example.org"]);

    expect(decideLinkFetchEffect(DOCS, next)).toBe(SaveEffects.LOOSENING);
  });

  it.each([
    ["public to an allowlist", PUBLIC, DOCS],
    ["public to off", PUBLIC, OFF],
    ["an allowlist to off", DOCS, OFF],
  ])("calls a move from %s tightening", (_move, current, next) => {
    expect(decideLinkFetchEffect(current, next)).toBe(SaveEffects.TIGHTENING);
  });

  it("calls a removed host tightening", () => {
    const current = stubPolicy(LinkFetchModes.ALLOWLIST, [
      "docs.example.com",
      "wiki.example.org",
    ]);

    expect(decideLinkFetchEffect(current, DOCS)).toBe(SaveEffects.TIGHTENING);
  });

  it.each([
    ["public", PUBLIC],
    ["off", OFF],
    ["an allowlist", DOCS],
  ])("calls a changed budget alone under %s neither", (_mode, current) => {
    const next = { ...current, maxTotalChars: BUDGET * 2 };

    expect(decideLinkFetchEffect(current, next)).toBe(SaveEffects.NEITHER);
  });

  it("calls the same hosts in another order neither", () => {
    const current = stubPolicy(LinkFetchModes.ALLOWLIST, [
      "a.example",
      "b.example",
    ]);
    const next = stubPolicy(LinkFetchModes.ALLOWLIST, [
      "b.example",
      "a.example",
    ]);

    expect(decideLinkFetchEffect(current, next)).toBe(SaveEffects.NEITHER);
  });
});
