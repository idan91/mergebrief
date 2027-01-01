// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DiffLineKinds } from "types/diff-lines";

import { CALLOUT_HOVER_DELAY_MS } from "@web/components/Callout/consts";
import {
  HOVER_INTERRUPTIONS,
  startColdCalloutTimers,
} from "@web/test/callouts";
import type { DiffLine } from "@web/utils/diffTokens/types";
import type { ComparisonRun } from "../../../../../../model/comparison/runs";
import { useRailHover } from "../../useRailHover";
import { RevisionJumpButton } from ".";

const RUN: ComparisonRun = {
  chunkId: "c1",
  file: "src/a.ts",
  rowIndexes: [0],
  kind: "added",
};

const LINE: DiffLine = {
  kind: DiffLineKinds.ADD,
  content: "b",
  newLine: 12,
};

const PREVIEWED_LOCATION = "New line 12";

interface RailHarnessProps {
  hasRow?: boolean;
}

/** The button on the rail's own hover state, with the location it previews. */
function RailHarness({ hasRow = true }: RailHarnessProps) {
  const rail = useRailHover();
  return (
    <>
      {hasRow ? (
        <RevisionJumpButton
          className={undefined}
          descriptionId={undefined}
          isJump={false}
          isStart
          line={LINE}
          placement={undefined}
          run={RUN}
          onRailEnter={rail.handleRailEnter}
          onRailLeave={rail.handleRailLeave}
          onRailRest={rail.handleRailRest}
          onRailRestEnd={rail.handleRailRestEnd}
        />
      ) : null}
      <output>{rail.railHover?.location}</output>
    </>
  );
}

function readPreviewedLocation(): string {
  return screen.getByRole("status").textContent ?? "";
}

/** A mouse arriving on the button: the pointer event, then the mouse one. */
function enterWithMouse(button: HTMLElement) {
  fireEvent.pointerEnter(button, { pointerType: "mouse" });
  fireEvent.mouseEnter(button);
}

function passHoverDelay() {
  act(() => {
    vi.advanceTimersByTime(CALLOUT_HOVER_DELAY_MS);
  });
}

beforeEach(() => {
  startColdCalloutTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("previews for a mouse only once it has rested on the button", () => {
  render(<RailHarness />);

  enterWithMouse(screen.getByRole("button"));
  expect(readPreviewedLocation()).toBe("");

  passHoverDelay();
  expect(readPreviewedLocation()).toBe(PREVIEWED_LOCATION);
});

it("previews nothing for a mouse that crosses the button", () => {
  render(<RailHarness />);
  const button = screen.getByRole("button");

  enterWithMouse(button);
  fireEvent.pointerLeave(button, { pointerType: "mouse" });
  passHoverDelay();

  expect(readPreviewedLocation()).toBe("");
});

it.each(HOVER_INTERRUPTIONS)(
  "%s ends the wait of a mouse resting on the button",
  (_name, interrupt) => {
    render(<RailHarness />);
    const button = screen.getByRole("button");

    enterWithMouse(button);
    interrupt(button);
    passHoverDelay();

    expect(readPreviewedLocation()).toBe("");
  },
);

it("previews at once on focus, and a blur is not undone by the rest", () => {
  render(<RailHarness />);
  const button = screen.getByRole("button");
  enterWithMouse(button);

  fireEvent.focus(button);
  expect(readPreviewedLocation()).toBe(PREVIEWED_LOCATION);

  fireEvent.blur(button);
  passHoverDelay();
  expect(readPreviewedLocation()).toBe("");
});

it("previews nothing for a touch before its tap", () => {
  render(<RailHarness />);
  const button = screen.getByRole("button");

  fireEvent.pointerEnter(button, { pointerType: "touch" });
  passHoverDelay();
  expect(readPreviewedLocation()).toBe("");

  fireEvent.click(button);
  expect(readPreviewedLocation()).toBe(PREVIEWED_LOCATION);
});

it("previews nothing once the row has left under a resting mouse", () => {
  const { rerender } = render(<RailHarness />);
  enterWithMouse(screen.getByRole("button"));

  rerender(<RailHarness hasRow={false} />);
  passHoverDelay();

  expect(readPreviewedLocation()).toBe("");
});
