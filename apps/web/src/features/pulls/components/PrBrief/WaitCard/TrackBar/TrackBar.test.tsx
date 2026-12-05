// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { I18nProvider } from "../../../../../../i18n/I18nProvider";
import { TrackBar, type TrackBarProps } from ".";

function makeTrackBar(overrides: Partial<TrackBarProps> = {}) {
  return (
    <I18nProvider>
      <TrackBar
        barRef={createRef<HTMLDivElement>()}
        heading="Generating the brief…"
        prRef={overrides.prRef}
        prTitle={overrides.prTitle}
        parts={overrides.parts}
        phase="generating"
        startedAt={undefined}
        status="running"
      />
    </I18nProvider>
  );
}

afterEach(cleanup);

describe("TrackBar", () => {
  it("copies the parts count into the bar, out of the reading order", () => {
    render(makeTrackBar({ parts: { done: 23, total: 57 } }));

    const copy = within(screen.getByTestId("wait-track-bar")).getByText(
      "Part 23 of 57 done.",
    );
    expect(copy.getAttribute("aria-hidden")).toBe("true");
  });

  it("copies the status head into the bar, out of the reading order", () => {
    render(makeTrackBar({ prTitle: "Fix the rail", prRef: "acme/widgets #7" }));

    const bar = within(screen.getByTestId("wait-track-bar"));
    const copy = bar
      .getByText("Generating the brief…")
      .closest("[aria-hidden]");
    expect(copy?.textContent).toBe(
      "Generating the brief…Fix the railacme/widgets #7",
    );
  });

  it("copies the status alone for a pull request it cannot name", () => {
    render(makeTrackBar());

    const bar = within(screen.getByTestId("wait-track-bar"));
    const copy = bar
      .getByText("Generating the brief…")
      .closest("[aria-hidden]");
    expect(copy?.textContent).toBe("Generating the brief…");
  });

  it("copies nothing into the bar before the parts are planned", () => {
    render(makeTrackBar());

    const bar = screen.getByTestId("wait-track-bar");
    expect(within(bar).queryByText(/part/i)).toBeNull();
  });

  it("reads the parts aloud from the line under the bar alone", () => {
    render(makeTrackBar({ parts: { done: 23, total: 57 } }));

    const line = screen.getByTestId("wait-progress");
    expect(line.getAttribute("aria-live")).toBe("polite");
    expect(line.textContent.trim()).toBe("Part 23 of 57 done.");
  });
});
