// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { I18nProvider } from "@web/i18n/I18nProvider";
import { BriefError } from ".";

describe("BriefError", () => {
  it("names the failed read and keeps the raw message off the page", () => {
    render(
      <I18nProvider>
        <BriefError
          error={new ApiError(ApiErrorCodes.NOT_FOUND, 404, "/api/briefs/x")}
          reset={() => undefined}
        />
      </I18nProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Brief failed to load" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "This pull request may not exist, or your GitHub account may not have access to it.",
      ),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("/api/briefs/x");
  });
});
