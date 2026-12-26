// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ExplanationFlow } from "types/explanation";
import { FlowDiagram } from ".";

const FLOW: ExplanationFlow = {
  caption: "One poll",
  paths: [
    { name: "Before PR", steps: [{ label: "Ask" }, { label: "Wait" }] },
    {
      name: "In this PR",
      steps: [
        {
          label: "Ask",
          detail: "Every `two` seconds",
          change: "changed",
          branch: {
            when: "If it fails",
            steps: [{ label: "Say why", change: "added" }],
          },
        },
        { label: "Wait", change: "removed" },
      ],
    },
  ],
};

it("reads as named lists in the order the steps run", () => {
  render(<FlowDiagram flow={FLOW} />);
  const figure = screen.getByRole("figure", { name: "One poll" });
  const [before, after] = within(figure).getAllByRole("list");
  expect(before?.textContent).toBe("AskWait");
  expect(within(figure).getByText("In this PR")).toBeTruthy();
  expect(after?.textContent).toBe(
    "ChangedAskEvery two secondsIf it failsNewSay whyRemovedWait",
  );
});

it("nests a branch under the step it leaves", () => {
  render(<FlowDiagram flow={FLOW} />);
  const step = screen
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText("If it fails"));
  expect(within(step!).getByRole("listitem").textContent).toBe("NewSay why");
});
