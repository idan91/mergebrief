import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";

import {
  NOTION_API_ORIGIN,
  buildJiraSiteOrigin,
  listJiraLinkHostSeeds,
  readJiraSite,
  readStoredJiraLinkHosts,
  checkJiraLinkHosts,
} from "../src/config/tracker-connections";

const LINK_HOSTS = InstanceConfigKeys.JIRA_LINK_HOSTS;

describe("a Jira Connection's origin", () => {
  it("is the site's own https origin", () => {
    expect(buildJiraSiteOrigin("Acme-Eng.atlassian.net")).toBe(
      "https://acme-eng.atlassian.net",
    );
  });

  it.each([
    "evil.example",
    "a.b.atlassian.net",
    "acme.atlassian.net.evil.example",
    "https://acme.atlassian.net",
    "acme.atlassian.net/path",
    "acme.atlassian.net:8443",
    "-acme.atlassian.net",
    "user@acme.atlassian.net",
    "",
  ])("is built from no site written %j", (site) => {
    expect(buildJiraSiteOrigin(site)).toBeUndefined();
  });

  it("reads back to the site it was built from", () => {
    expect(readJiraSite("https://acme.atlassian.net")).toBe(
      "acme.atlassian.net",
    );
  });

  it.each([
    "https://evil.example",
    "http://acme.atlassian.net",
    "https://acme.atlassian.net:444",
    "https://a.b.atlassian.net",
    "https://acme.atlassian.net/path",
    "https://user@acme.atlassian.net",
    NOTION_API_ORIGIN,
    "not a url",
  ])("reads no site out of %j", (origin) => {
    expect(readJiraSite(origin)).toBeUndefined();
  });
});

describe("readStoredJiraLinkHosts", () => {
  it("reads none where nothing is stored", () => {
    expect(readStoredJiraLinkHosts(new Map())).toEqual({
      hosts: [],
      unreadable: false,
    });
  });

  it("reads the stored hosts", () => {
    const settings = new Map([[LINK_HOSTS, ["jira.acme.example"]]]);

    expect(readStoredJiraLinkHosts(settings)).toEqual({
      hosts: ["jira.acme.example"],
      unreadable: false,
    });
  });

  it.each([
    ["an atlassian.net host", ["acme.atlassian.net"]],
    ["a host twice", ["a.example", "a.example"]],
    ["five hosts", ["a.ex", "b.ex", "c.ex", "d.ex", "e.ex"]],
    ["a URL", ["https://a.example"]],
    ["no list", "a.example"],
  ])("reads none, as unreadable, from %s", (_name, stored) => {
    const settings = new Map<string, unknown>([[LINK_HOSTS, stored]]);

    expect(readStoredJiraLinkHosts(settings)).toEqual({
      hosts: [],
      unreadable: true,
    });
  });
});

describe("listJiraLinkHostSeeds", () => {
  it("copies the file's Jira link hosts", () => {
    const seeds = listJiraLinkHostSeeds([
      { type: "jira", site: "acme.atlassian.net", linkHosts: ["a.example"] },
    ]);

    expect(seeds).toEqual([[LINK_HOSTS, ["a.example"]]]);
  });

  it("copies none where the file names no Jira entry or no host", () => {
    expect(listJiraLinkHostSeeds([])).toEqual([[LINK_HOSTS, []]]);
    expect(
      listJiraLinkHostSeeds([{ type: "jira", site: "acme.atlassian.net" }]),
    ).toEqual([[LINK_HOSTS, []]]);
  });
});

describe("checkJiraLinkHosts", () => {
  it("answers the list lowercased", () => {
    expect(checkJiraLinkHosts(["Jira.Acme.com"])).toEqual({
      ok: true,
      value: ["jira.acme.com"],
    });
  });

  it("names the position of each host it refuses, never the host", () => {
    const checked = checkJiraLinkHosts(["jira.acme.com", "acme.atlassian.net"]);

    expect(checked).toEqual({ ok: false, error: ["1"] });
  });

  it("refuses a host twice in any case", () => {
    expect(checkJiraLinkHosts(["a.acme.com", "A.acme.com"]).ok).toBe(false);
  });
});
