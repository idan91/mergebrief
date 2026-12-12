// The part of a Connection's opened text that is sent as its secret, and that
// the output secret guard scans a brief for.
import { formatJiraCredential } from "persistence";
import { ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { JIRA_EMAIL, JIRA_TOKEN } from "./helpers";
import { readSecretPart } from "../src/connections/secret";

describe("the secret part of a Connection", () => {
  it("is the token alone for a Jira account, without its email", () => {
    const opened = formatJiraCredential({
      email: JIRA_EMAIL,
      token: JIRA_TOKEN,
    });

    expect(readSecretPart(ConnectionTypes.JIRA, opened)).toBe(JIRA_TOKEN);
  });

  it("is the whole text for a Jira row that holds no account", () => {
    expect(readSecretPart(ConnectionTypes.JIRA, "not-an-account")).toBe(
      "not-an-account",
    );
  });

  it.each([ConnectionTypes.NOTION, ConnectionTypes.ANTHROPIC])(
    "is the whole text for a %s row",
    (type) => {
      const opened = "secret_0123456789abcdef0123456789";

      expect(readSecretPart(type, opened)).toBe(opened);
    },
  );
});
