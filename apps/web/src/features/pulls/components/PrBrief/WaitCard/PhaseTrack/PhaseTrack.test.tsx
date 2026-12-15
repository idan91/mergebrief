// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { I18nProvider } from "@web/i18n/I18nProvider";
import { PhaseTrack, type PhaseTrackProps } from ".";

afterEach(cleanup);

function mountTrack(props: PhaseTrackProps): HTMLElement {
  render(
    <I18nProvider>
      <PhaseTrack
        parts={props.parts}
        phase={props.phase}
        status={props.status}
      />
    </I18nProvider>,
  );
  return screen.getByRole("list", { name: "Generation progress" });
}

function readSegmentCounts(track: HTMLElement): number[] {
  return within(track)
    .getAllByRole("listitem")
    .map((step) => within(step).queryAllByTestId("phase-track-segment").length);
}

describe("PhaseTrack", () => {
  it.each([
    ["pending", undefined, "Waiting"],
    ["running", undefined, "Generating"],
    ["running", "unknown", "Generating"],
  ] as const)(
    "provides a compact label for %s with phase %s",
    (status, phase, label) => {
      const track = mountTrack({ status, phase, parts: undefined });
      expect(within(track).getByText(label).getAttribute("aria-hidden")).toBe(
        "true",
      );
      expect(track.querySelector('[data-state="active"]')).toBeNull();
    },
  );

  it("is an ordered list named for the generation's progress", () => {
    const track = mountTrack({
      status: "running",
      phase: "fetching",
      parts: undefined,
    });

    expect(within(track).queryByText("Generating")).toBeNull();
    expect(track.tagName).toBe("OL");
    expect(within(track).getAllByRole("listitem")).toHaveLength(4);
  });

  it("speaks each step's label with its state", () => {
    const track = mountTrack({
      status: "running",
      phase: "generating",
      parts: undefined,
    });

    expect(within(track).getByText("Fetch, done")).toBeTruthy();
    expect(within(track).getByText("Redact, done")).toBeTruthy();
    expect(within(track).getByText("Generate, in progress")).toBeTruthy();
    expect(within(track).getByText("Save, not started")).toBeTruthy();
  });

  it("speaks every step as not started while pending", () => {
    const track = mountTrack({
      status: "pending",
      phase: undefined,
      parts: undefined,
    });

    expect(within(track).getByText("Fetch, not started")).toBeTruthy();
    expect(within(track).getByText("Save, not started")).toBeTruthy();
  });

  it("draws one segment per planned part on the generate step", () => {
    const track = mountTrack({
      status: "running",
      phase: "generating",
      parts: { done: 1, total: 3 },
    });

    expect(readSegmentCounts(track)).toEqual([1, 1, 3, 1]);
  });

  it("checks off a done step beside its visible label", () => {
    const track = mountTrack({
      status: "running",
      phase: "redacting",
      parts: undefined,
    });
    const [fetch, redact] = within(track).getAllByRole("listitem");

    expect(fetch?.querySelector("[data-icon='check']")).not.toBeNull();
    expect(redact?.querySelector("[data-icon='check']")).toBeNull();
  });

  it("hides the rail and the visible label from assistive tech", () => {
    const track = mountTrack({
      status: "running",
      phase: "generating",
      parts: { done: 0, total: 2 },
    });
    const segments = within(track).getAllByTestId("phase-track-segment");
    const label = within(track).getByText("Generate");

    expect(
      segments.every((segment) => segment.closest("[aria-hidden='true']")),
    ).toBe(true);
    expect(label.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("announces nothing itself and takes no focus", () => {
    const track = mountTrack({
      status: "running",
      phase: "writing",
      parts: undefined,
    });

    expect(track.closest("[aria-live]")).toBeNull();
    expect(
      track.querySelector("[aria-live], [role='status'], [tabindex]"),
    ).toBeNull();
  });
});
