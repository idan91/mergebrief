import { describe, expect, it } from "vitest";

import {
  EMAIL_INVALID,
  SECRET_COPY,
  SITE_INVALID,
} from "../../connections/consts";
import { checkConnectionForm } from "./utils";

const TOKEN = "ntn_0123456789abcdefghij";
const TOKEN_RULES = { isJira: false, copy: SECRET_COPY.token };
const JIRA_RULES = { isJira: true, copy: SECRET_COPY.token };

describe("checkConnectionForm", () => {
  it("sends only the secret for a service that takes no site", () => {
    const text = {
      secret: ` ${TOKEN} `,
      email: "ops@acme.example",
      site: "acme",
    };
    expect(checkConnectionForm(text, TOKEN_RULES)).toEqual({
      body: { secret: TOKEN },
      problems: {},
    });
  });

  it("sends a Jira save's site lowercased and email trimmed", () => {
    const text = { secret: TOKEN, email: " ops@acme.example ", site: " Acme " };
    expect(checkConnectionForm(text, JIRA_RULES)).toEqual({
      body: { secret: TOKEN, email: "ops@acme.example", site: "acme" },
      problems: {},
    });
  });

  it("refuses each bad field at once and sends nothing", () => {
    const text = { secret: "short", email: "ops", site: "acme.atlassian.net" };
    expect(checkConnectionForm(text, JIRA_RULES)).toEqual({
      body: undefined,
      problems: {
        secret: SECRET_COPY.token.secretInvalid,
        email: EMAIL_INVALID,
        site: SITE_INVALID,
      },
    });
  });
});
