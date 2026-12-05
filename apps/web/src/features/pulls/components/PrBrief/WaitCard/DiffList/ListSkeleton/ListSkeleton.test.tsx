// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import { I18nProvider } from "../../../../../../../i18n/I18nProvider";
import { ListSkeleton } from ".";
import styles from "./ListSkeleton.module.scss";

afterEach(cleanup);

/** The shapes as drawn once: the shine draws them a second time. */
function renderShapes(view: DiffView): Element {
  render(
    <I18nProvider>
      <ListSkeleton view={view} />
    </I18nProvider>,
  );
  const shapes = screen
    .getByTestId("diff-list-skeleton")
    .querySelector(":scope > [aria-hidden='true']");
  if (shapes === null) {
    throw new Error("the skeleton draws its shapes in a hidden layer");
  }
  return shapes;
}

describe("ListSkeleton", () => {
  it("draws every line as a unified diff row: two numbers and the code", () => {
    const rows = renderShapes(DiffViews.UNIFIED).querySelectorAll(
      "[data-view='unified']",
    );

    expect(rows).toHaveLength(19);
    expect(rows[0]?.children).toHaveLength(3);
  });

  it("draws both sides of every line where the list reads split", () => {
    const rows = renderShapes(DiffViews.SPLIT).querySelectorAll(
      "[data-view='split']",
    );

    expect(rows).toHaveLength(19);
    expect(rows[0]?.children).toHaveLength(4);
  });

  it("opens each file on a hunk band with no expand arrow", () => {
    const lanes = renderShapes(DiffViews.UNIFIED).querySelectorAll(
      "[data-variant='hunk']",
    );

    expect(lanes).toHaveLength(3);
    expect(lanes[0]?.getAttribute("data-arrows")).toBe("0");
  });

  it("guesses no change: every row is context in the colourless ink", () => {
    const shapes = renderShapes(DiffViews.UNIFIED);
    const changed = shapes.querySelectorAll(
      "[data-variant='added'], [data-variant='removed'], [data-variant='empty']",
    );

    expect(changed).toHaveLength(0);
    expect(
      screen.getByTestId("diff-list-skeleton").getAttribute("data-ink"),
    ).toBe("neutral");
  });

  it("sizes the number columns for three digits", () => {
    const lines = renderShapes(DiffViews.UNIFIED).querySelector(
      "[data-view='unified']",
    )?.parentElement;

    expect(lines?.style.getPropertyValue("--skeleton-digits")).toBe("3");
  });

  it("is the list its split rows read the width of", () => {
    renderShapes(DiffViews.SPLIT);
    const named = styles["skeleton"];

    expect(named).toBeDefined();
    expect(screen.getByTestId("diff-list-skeleton").className).toContain(named);
  });

  it("draws the rows with no rail, as the page's diff table does", () => {
    const lines = renderShapes(DiffViews.SPLIT).querySelector(
      "[data-view='split']",
    )?.parentElement;

    expect(lines?.style.getPropertyValue("--skeleton-rail")).toBe("0");
  });
});
