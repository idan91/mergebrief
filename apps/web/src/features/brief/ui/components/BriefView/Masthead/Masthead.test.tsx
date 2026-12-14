// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CollapsibleBar } from "@web/components/CollapsibleBar";
import { BarHeadingLevels } from "@web/components/CollapsibleBar/types";
import { briefFixture } from "@web/features/brief/test-utils";
import { summarizeProgress } from "@web/features/brief/ui/utils/progress";
import { buildBriefViewModel } from "../../../../model/utils/view-model";
import { PANEL_HEIGHT_PROPERTY, CHANGELOG_HEIGHT_PROPERTY } from "./consts";
import { Masthead } from ".";

const model = buildBriefViewModel(briefFixture);
const totals = summarizeProgress(model, new Set(), {});
const summary = "Summary.\n\n## Changelog\n\n- First item";

function overview(text: string) {
  return (
    <Masthead
      brief={{ ...briefFixture, summary: text }}
      model={model}
      totals={totals}
      ownDraft={false}
    >
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        title="Outer"
        open
        onToggle={() => {}}
      >
        <CollapsibleBar
          headingLevel={BarHeadingLevels.H3}
          title="Nested"
          open
          onToggle={() => {}}
        >
          Inner
        </CollapsibleBar>
      </CollapsibleBar>
      <CollapsibleBar
        headingLevel={BarHeadingLevels.H2}
        title="Closed"
        open={false}
        onToggle={() => {}}
      >
        <CollapsibleBar
          headingLevel={BarHeadingLevels.H3}
          title="Hidden"
          open
          onToggle={() => {}}
        >
          Hidden content
        </CollapsibleBar>
      </CollapsibleBar>
    </Masthead>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("measures initially open folds once and releases all observed elements", () => {
  const observed = new Map<Element, () => void>();
  class Observer extends ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      super(callback);
      this.callback = callback;
    }
    override observe(target: Element) {
      observed.set(target, () => this.callback([], this));
      this.targets.add(target);
    }
    private readonly targets = new Set<Element>();
    override disconnect() {
      for (const target of this.targets) {
        observed.delete(target);
      }
      this.targets.clear();
    }
  }
  vi.stubGlobal("ResizeObserver", Observer);
  const bounds = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 0, 100, 120));
  const { rerender, unmount } = render(overview(summary));
  const grid = screen.getByTestId("masthead");
  const stack = screen.getByTestId("masthead-folds").parentElement!;
  const card = within(screen.getByTestId("stats-card"));
  expect(observed.has(card.getByTestId("split-bar"))).toBe(true);
  expect(
    observed.has(
      card.getByRole("list", { name: "Attention split by concern" }),
    ),
  ).toBe(true);
  const measure = observed.get(stack)!;
  measure();
  expect(grid.style.getPropertyValue(PANEL_HEIGHT_PROPERTY)).toBe("120px");
  fireEvent.click(screen.getByRole("button", { name: "Show changelog" }));
  const details = screen.getByTestId("stats-card").parentElement!;
  const changelogHeight = () =>
    details.style.getPropertyValue(CHANGELOG_HEIGHT_PROPERTY);
  expect(changelogHeight()).toBe("120px");
  bounds.mockReturnValue(new DOMRect(0, 0, 100, 200));
  rerender(overview(summary + "\n- Second item"));
  expect(changelogHeight()).toBe("200px");
  rerender(overview("No changelog"));
  expect(changelogHeight()).toBe("");
  unmount();
  expect(observed.size).toBe(0);
});
