// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  resolveInheritedDeclaration,
  scopeCompiledRules,
} from "@web/test/compiled-css";
import { Button } from "../Button";
import { EmptyBlock } from ".";
import styles from "./EmptyBlock.module.scss";

const STYLESHEET = join(
  dirname(fileURLToPath(import.meta.url)),
  "EmptyBlock.module.scss",
);
const RULES = scopeCompiledRules(
  parseCompiledRules(compileStylesheet(STYLESHEET)),
  styles,
);
const PANEL_ACTION_ROOM = ["0", "var(--space-3)", "var(--space-4)"];
const UNBROKEN_LENGTH = 100;

/** What adds up to the room over the action: the margin above it, the block's gap, its own margin. */
function readRoomOverAction(): string[] {
  const block = screen.getByTestId("empty-block");
  const action = block.lastElementChild;
  const above = action?.previousElementSibling;
  if (action === null || above === null || above === undefined) {
    throw new Error("the block holds no action under its words");
  }
  return [
    resolveInheritedDeclaration(above, RULES, "margin-block-end") ?? "0",
    resolveInheritedDeclaration(block, RULES, "gap") ?? "",
    resolveInheritedDeclaration(action, RULES, "margin-block-start") ?? "",
  ];
}

describe("EmptyBlock", () => {
  it("renders the heading it is handed, the detail and the action", () => {
    render(
      <EmptyBlock
        action={<Button type="button">Clear</Button>}
        detail="Merged rows are hidden."
        heading={<h3>No match</h3>}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 3, name: "No match" }),
    ).toBeTruthy();
    expect(screen.getByText("Merged rows are hidden.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
  });

  it("leaves out the detail and the action when it has none", () => {
    render(<EmptyBlock heading={<h2>Nothing here</h2>} />);

    expect(screen.getByTestId("empty-block").childElementCount).toBe(1);
  });

  it("leads with the hidden brand loader while busy", () => {
    render(<EmptyBlock busy detail="Soon." heading={<h1>Generating</h1>} />);
    const loader = screen.getByTestId("empty-block-loader");
    const heading = screen.getByRole("heading", { level: 1 });

    expect(loader.getAttribute("aria-hidden")).toBe("true");
    expect(loader.getAttribute("data-tone")).toBe("brand");
    expect(loader.getAttribute("data-size")).toBe("lg");
    expect(
      loader.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    cleanup();
    render(<EmptyBlock heading={<h1>Done</h1>} />);
    expect(screen.queryByTestId("empty-block-loader")).toBeNull();
  });

  it("marks the block as a panel only when it stands in a list's place", () => {
    render(<EmptyBlock panel heading={<h3>No match</h3>} />);
    expect(screen.getByTestId("empty-block").dataset["variant"]).toBe("panel");

    cleanup();
    render(<EmptyBlock heading={<h3>No match</h3>} />);
    expect(
      screen.getByTestId("empty-block").dataset["variant"],
    ).toBeUndefined();
  });

  it("keeps a panel's action as far under a detail as under the heading", () => {
    const action = <Button type="button">Clear</Button>;
    render(
      <EmptyBlock
        panel
        action={action}
        detail="Merged rows are hidden."
        heading={<h3>No match</h3>}
      />,
    );
    const underDetail = readRoomOverAction();

    cleanup();
    render(<EmptyBlock panel action={action} heading={<h3>No match</h3>} />);
    const underHeading = readRoomOverAction();

    expect(underDetail).toEqual(PANEL_ACTION_ROOM);
    expect(underHeading).toEqual(PANEL_ACTION_ROOM);
  });

  it("breaks a 100-character unbroken heading inside the panel's column", () => {
    const unbroken = "a".repeat(UNBROKEN_LENGTH);
    render(
      <EmptyBlock
        panel
        action={<Button type="button">Clear search</Button>}
        heading={<h3>{unbroken}</h3>}
      />,
    );
    const block = screen.getByTestId("empty-block");
    const heading = screen.getByRole("heading", { level: 3, name: unbroken });

    expect(
      resolveInheritedDeclaration(block, RULES, "grid-template-columns"),
    ).toBe("minmax(0, 1fr)");
    expect(resolveInheritedDeclaration(heading, RULES, "overflow-wrap")).toBe(
      "anywhere",
    );
  });

  it("leads the block with the ghost mark, never while busy", () => {
    render(<EmptyBlock ghostMark heading={<h1>No brief yet</h1>} />);
    expect(screen.getByTestId("ghost-mark").getAttribute("aria-hidden")).toBe(
      "true",
    );

    cleanup();
    render(<EmptyBlock busy ghostMark heading={<h1>Generating</h1>} />);
    expect(screen.queryByTestId("ghost-mark")).toBeNull();
    expect(screen.getByTestId("empty-block-loader")).toBeTruthy();
  });

  it("prints the note after the detail", () => {
    render(
      <EmptyBlock
        detail="It stopped."
        heading={<h1>Failed</h1>}
        note="3 attempts so far."
      />,
    );

    const block = screen.getByTestId("empty-block");
    const lines = [...block.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toEqual(["It stopped.", "3 attempts so far."]);
  });
});
