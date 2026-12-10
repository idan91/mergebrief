import { InstanceConfigKeys } from "types/instance-config";
import { LinkFetchModes, type LinkFetchPolicy } from "types/link-fetch";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_LINK_FETCH,
  listLinkFetchSeeds,
  readStoredLinkFetch,
  type StoredLinkFetchSource,
} from "../src/config/link-fetch";

const MODE = InstanceConfigKeys.LINK_FETCH_MODE;
const HOSTS = InstanceConfigKeys.LINK_FETCH_HOSTS;
const MAX_CHARS = InstanceConfigKeys.LINK_FETCH_MAX_CHARS;

const OFF: LinkFetchPolicy = {
  mode: LinkFetchModes.OFF,
  hosts: [],
  maxTotalChars: DEFAULT_LINK_FETCH.maxTotalChars,
};

function stubReading(
  values: Record<string, unknown>,
  hosts?: readonly string[],
): StoredLinkFetchSource {
  const entries = new Map<string, readonly { entryKey: string }[]>();
  if (hosts !== undefined) {
    entries.set(
      HOSTS,
      hosts.map((entryKey) => ({ entryKey })),
    );
  }
  return { settings: new Map(Object.entries(values)), entries };
}

describe("readStoredLinkFetch", () => {
  it("reads off where no mode is stored, whatever else is", () => {
    expect(readStoredLinkFetch(stubReading({}))).toEqual({
      policy: OFF,
      unreadableKeys: [],
    });
    expect(
      readStoredLinkFetch(stubReading({ [MAX_CHARS]: 12_000 }, ["a.example"])),
    ).toEqual({ policy: OFF, unreadableKeys: [] });
  });

  it("reads the built-in budget where only the mode is stored", () => {
    expect(readStoredLinkFetch(stubReading({ [MODE]: "public" }))).toEqual({
      policy: DEFAULT_LINK_FETCH,
      unreadableKeys: [],
    });
  });

  it("reads an allowlist with its hosts in the order they were added", () => {
    const reading = stubReading({ [MODE]: "allowlist", [MAX_CHARS]: 12_000 }, [
      "docs.example.com",
      "wiki.example.org",
    ]);

    expect(readStoredLinkFetch(reading)).toEqual({
      policy: {
        mode: LinkFetchModes.ALLOWLIST,
        hosts: ["docs.example.com", "wiki.example.org"],
        maxTotalChars: 12_000,
      },
      unreadableKeys: [],
    });
  });

  it("leaves out hosts a mode other than the allowlist does not read", () => {
    const reading = stubReading({ [MODE]: "public" }, ["docs.example.com"]);

    expect(readStoredLinkFetch(reading).policy).toEqual(DEFAULT_LINK_FETCH);
  });

  it("reads a stored mode that does not parse as off and names its key", () => {
    const reading = stubReading({ [MODE]: "everything", [MAX_CHARS]: 9000 });

    expect(readStoredLinkFetch(reading)).toEqual({
      policy: OFF,
      unreadableKeys: [MODE],
    });
  });

  it("reads a budget that does not parse as off, never as public", () => {
    const reading = stubReading({ [MODE]: "public", [MAX_CHARS]: -5 });

    expect(readStoredLinkFetch(reading)).toEqual({
      policy: OFF,
      unreadableKeys: [MAX_CHARS],
    });
  });

  it("reads a stored host that is no exact hostname as off", () => {
    const reading = stubReading({ [MODE]: "allowlist" }, [
      "docs.example.com",
      "https://evil.example.com/",
    ]);

    expect(readStoredLinkFetch(reading)).toEqual({
      policy: OFF,
      unreadableKeys: [HOSTS],
    });
  });

  it("reads an allowlist whose hosts were never copied as off", () => {
    const reading = stubReading({ [MODE]: "allowlist" });

    expect(readStoredLinkFetch(reading)).toEqual({
      policy: OFF,
      unreadableKeys: [HOSTS],
    });
  });
});

describe("listLinkFetchSeeds", () => {
  it("copies the mode and the budget as values and each host as an entry", () => {
    const policy: LinkFetchPolicy = {
      mode: LinkFetchModes.ALLOWLIST,
      hosts: ["docs.example.com"],
      maxTotalChars: 20_000,
    };

    expect(listLinkFetchSeeds(policy)).toEqual({
      values: [
        [MODE, "allowlist"],
        [MAX_CHARS, 20_000],
      ],
      hosts: {
        listKey: HOSTS,
        entries: [{ entryKey: "docs.example.com", value: null }],
      },
    });
  });

  it("reads back what it copies", () => {
    const policy: LinkFetchPolicy = {
      mode: LinkFetchModes.ALLOWLIST,
      hosts: ["docs.example.com", "wiki.example.org"],
      maxTotalChars: 20_000,
    };
    const seeds = listLinkFetchSeeds(policy);
    const reading = stubReading(
      Object.fromEntries(seeds.values),
      seeds.hosts.entries.map((entry) => entry.entryKey),
    );

    expect(readStoredLinkFetch(reading).policy).toEqual(policy);
  });
});
