// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MarkLoaderTones } from "@web/components/MarkLoader/types";
import { I18nProvider } from "../../../../../../i18n/I18nProvider";
import { RowEnd } from ".";

const AT = "2026-09-20T10:00:00Z";

afterEach(cleanup);

describe("RowEnd", () => {
  it("draws an awaiting head with the cursor-click glyph and its label", () => {
    const view = render(
      <I18nProvider>
        <RowEnd
          draft={false}
          generation={{ status: "awaiting-trigger", updatedAt: AT }}
          state="open"
        />
      </I18nProvider>,
    );

    const signal = view.container.querySelector(
      '[data-generation="awaiting-trigger"]',
    );
    expect(
      signal?.querySelector("[data-icon]")?.getAttribute("data-icon"),
    ).toBe("cursor-click");
    expect(signal?.textContent).toBe("On demand");
  });

  it("leads a running row with the muted mark loader", () => {
    const view = render(
      <I18nProvider>
        <RowEnd
          draft={false}
          generation={{ status: "running", updatedAt: AT }}
          state="open"
        />
      </I18nProvider>,
    );

    const loader = view.container.querySelector(
      '[data-generation="running"] [data-tone]',
    );
    expect(loader?.getAttribute("data-tone")).toBe(MarkLoaderTones.MUTED);
  });

  it("draws held and waiting heads with their own glyph and a word", () => {
    const view = render(
      <I18nProvider>
        <RowEnd
          draft={false}
          generation={{
            status: "held",
            updatedAt: AT,
            unmetConditions: [{ kind: "labels", setBy: "repo", labels: ["x"] }],
          }}
          state="open"
        />
        <RowEnd
          draft={false}
          generation={{
            status: "held",
            updatedAt: AT,
            unmetConditions: [
              {
                kind: "bots",
                setBy: "repo",
                bot: "coderabbit",
                verdict: "finished",
                state: "running",
              },
            ],
          }}
          state="open"
        />
      </I18nProvider>,
    );

    const held = view.container.querySelector('[data-generation="held"]');
    const waiting = view.container.querySelector('[data-generation="waiting"]');
    expect(held?.textContent).toBe("Held");
    expect(held?.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe(
      "hand-palm",
    );
    expect(waiting?.textContent).toBe("Waiting");
    expect(
      waiting?.querySelector("[data-icon]")?.getAttribute("data-icon"),
    ).toBe("hourglass-medium");
  });
});
