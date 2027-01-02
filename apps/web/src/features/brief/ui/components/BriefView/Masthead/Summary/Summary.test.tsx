// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LocalBriefKinds } from "contract";
import { afterEach, describe, expect, it } from "vitest";

import type { Brief } from "../../../../../model/types";
import { briefFixture } from "../../../../../test-utils/fixtures";
import { useMediaGallery } from "../MediaStrip/useMediaGallery";
import { deriveSummaryLayout } from "./utils";
import { Summary } from ".";

interface SummaryFixtureProps {
  brief: Brief;
}

function SummaryFixture({ brief }: SummaryFixtureProps) {
  const gallery = useMediaGallery(brief);
  const layout = deriveSummaryLayout(brief, gallery.entries);
  return <Summary brief={brief} gallery={gallery} layout={layout} />;
}

function renderSummary(brief: Brief) {
  return render(<SummaryFixture brief={brief} />);
}

const LEDE = "Adds a retry to the upload.";
const WITH_CHANGELOG = `${LEDE}\n\n## Changelog\n\n- Retries twice`;

describe("Summary", () => {
  it("keeps both panels stationary from the first frame", () => {
    renderSummary(briefFixture);
    const summary = screen.getByTestId("brief-summary");
    expect(summary.classList.contains("reveal")).toBe(false);
    expect(summary.querySelectorAll(":scope > .reveal")).toHaveLength(0);
  });

  afterEach(() => {
    cleanup();
  });

  it("never parses html in the summary", () => {
    const withHtml: Brief = {
      ...briefFixture,
      summary: 'Returns Result<T>. <img alt="Summary image" src="x.png" />',
    };
    renderSummary(withHtml);

    expect(screen.queryByRole("img", { name: "Summary image" })).toBeNull();
    expect(screen.getByTestId("brief-summary").textContent).toContain(
      '<img alt="Summary image"',
    );
  });
});

describe("Summary heading", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows the overview and discloses the changelog on request", () => {
    renderSummary({ ...briefFixture, summary: WITH_CHANGELOG });

    const headings = screen.getAllByRole("heading");
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Overview",
    ]);
    expect(headings[0]?.tagName).toBe("H2");
    fireEvent.click(screen.getByRole("button", { name: "Show changelog" }));
    expect(screen.getByText("Retries twice")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Changelog", level: 3 }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide changelog" }));
    expect(screen.queryByRole("heading", { name: "Changelog" })).toBeNull();
  });

  it("adds no Summary heading when the summary opens with its own", () => {
    renderSummary({
      ...briefFixture,
      summary: `## Overview\n\n${WITH_CHANGELOG}`,
    });

    expect(
      screen.queryByRole("heading", { name: "Overview", level: 2 }),
    ).toBeNull();
    expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
  });

  it("lets the Delta eyebrow name a Delta summary instead", () => {
    renderSummary({
      ...briefFixture,
      summary: WITH_CHANGELOG,
      artifactKind: LocalBriefKinds.DELTA,
    });

    expect(
      screen.queryByRole("heading", { name: "Overview", level: 2 }),
    ).toBeNull();
    expect(screen.getByText("Delta brief")).toBeTruthy();
  });
});
