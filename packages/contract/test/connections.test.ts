import { describe, expect, it } from "vitest";
import {
  ConnectionSecretBounds,
  JiraEmailBounds,
  parseConnectionSecret,
  parseJiraEmail,
  parseJiraSiteLabel,
  readJiraSiteLabel,
} from "../src/index";

const KEY = "sk-test-0123456789abcdef";

describe("parseConnectionSecret", () => {
  it("answers a key as it was sent", () => {
    expect(parseConnectionSecret(KEY)).toBe(KEY);
  });

  it("trims the space and the line break a paste leaves around a key", () => {
    expect(parseConnectionSecret(`  ${KEY}\n`)).toBe(KEY);
  });

  it("takes a key at each end of the length range", () => {
    const shortest = "k".repeat(ConnectionSecretBounds.MIN_LENGTH);
    const longest = "k".repeat(ConnectionSecretBounds.MAX_LENGTH);

    expect(parseConnectionSecret(shortest)).toBe(shortest);
    expect(parseConnectionSecret(longest)).toBe(longest);
  });

  it("refuses a key one character outside the length range", () => {
    const tooShort = "k".repeat(ConnectionSecretBounds.MIN_LENGTH - 1);
    const tooLong = "k".repeat(ConnectionSecretBounds.MAX_LENGTH + 1);

    expect(parseConnectionSecret(tooShort)).toBeUndefined();
    expect(parseConnectionSecret(tooLong)).toBeUndefined();
  });

  it("counts the length after trimming", () => {
    const padded = `${"k".repeat(ConnectionSecretBounds.MIN_LENGTH - 1)}  `;

    expect(parseConnectionSecret(padded)).toBeUndefined();
  });

  it.each([
    ["a space", "sk-test-01234567 89abcdef"],
    ["a tab", "sk-test-01234567\t89abcdef"],
    ["a line break", "sk-test-01234567\n89abcdef"],
    ["a NUL", "sk-test-01234567\u000089abcdef"],
    ["a delete character", "sk-test-01234567\u007f89abcdef"],
    ["a no-break space", "sk-test-01234567 89abcdef"],
  ])("refuses a key with %s inside it", (_name, secret) => {
    expect(parseConnectionSecret(secret)).toBeUndefined();
  });
});

describe("parseJiraSiteLabel", () => {
  it("answers the label of a site, lowercased and trimmed", () => {
    expect(parseJiraSiteLabel(" Acme-Eng ")).toBe("acme-eng");
  });

  it("takes a label of 63 characters", () => {
    const longest = "a".repeat(63);

    expect(parseJiraSiteLabel(longest)).toBe(longest);
  });

  it.each([
    ["an empty site", ""],
    ["a whole host", "acme.atlassian.net"],
    ["another domain", "acme.example.com"],
    ["a scheme", "https://acme"],
    ["a path", "acme/rest"],
    ["a port", "acme:443"],
    ["a user part", "user@acme"],
    ["a query", "acme?x=1"],
    ["a leading hyphen", "-acme"],
    ["a trailing hyphen", "acme-"],
    ["an underscore", "ac_me"],
    ["a space inside", "ac me"],
    ["a label of 64 characters", "a".repeat(64)],
    ["a percent escape", "acme%2e"],
    ["a non-ASCII letter", "acmé"],
  ])("refuses %s", (_name, site) => {
    expect(parseJiraSiteLabel(site)).toBeUndefined();
  });
});

describe("readJiraSiteLabel", () => {
  it("reads the label off the origin a Jira Connection is sealed for", () => {
    expect(readJiraSiteLabel("https://acme.atlassian.net")).toBe("acme");
  });

  it.each([
    ["another domain", "https://acme.example.com"],
    ["two labels", "https://eu.acme.atlassian.net"],
    ["plain http", "http://acme.atlassian.net"],
    ["no URL", "acme"],
  ])("reads none off %s", (_name, host) => {
    expect(readJiraSiteLabel(host)).toBeUndefined();
  });
});

describe("parseJiraEmail", () => {
  it("answers an email trimmed", () => {
    expect(parseJiraEmail(" ops@acme.example\n")).toBe("ops@acme.example");
  });

  it.each([
    ["an empty email", ""],
    ["no at sign", "ops.acme.example"],
    ["two at signs", "ops@team@acme.example"],
    ["nothing before the at sign", "@acme.example"],
    ["nothing after the at sign", "ops@"],
    ["a space inside", "ops @acme.example"],
    ["a line break inside", "ops\n@acme.example"],
    ["too many characters", `${"o".repeat(JiraEmailBounds.MAX_LENGTH)}@a`],
  ])("refuses %s", (_name, email) => {
    expect(parseJiraEmail(email)).toBeUndefined();
  });
});
