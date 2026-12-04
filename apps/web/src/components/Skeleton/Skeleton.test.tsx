// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { compileStylesheet } from "@web/test/compiled-css";
import { Skeleton } from ".";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubReducedMotion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query === "(prefers-reduced-motion: reduce)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_CSS = compileStylesheet(join(TEST_DIR, "Skeleton.module.scss"));
const SWEEPS_BEFORE_SCRIPT =
  /animation: shine-band var\(--shine-cycle\) linear var\(--shine-delay, 0ms\)\s+infinite;/;
const REDUCED_MOTION_HIDES_SHINE =
  /@media \(prefers-reduced-motion: reduce\) \{\s*\.shine \{\s*display: none;/;

const SHAPES = (
  <>
    <Skeleton.Rectangle width="40%" />
    <Skeleton.Rectangle height="2rem" />
  </>
);

describe("Skeleton", () => {
  it("marks itself busy and names the wait for a screen reader", () => {
    render(
      <Skeleton data-testid="skeleton" label="Loading the files">
        {SHAPES}
      </Skeleton>,
    );

    const skeleton = screen.getByTestId("skeleton");
    expect(skeleton.getAttribute("aria-busy")).toBe("true");
    expect(skeleton.textContent).toBe("Loading the files");
  });

  it("hides its shapes from assistive tech", () => {
    render(
      <Skeleton data-testid="skeleton" label="Loading the files">
        {SHAPES}
      </Skeleton>,
    );

    const shapes = screen.getByTestId("skeleton").children[1];
    expect(shapes?.getAttribute("aria-hidden")).toBe("true");
    expect(shapes?.children).toHaveLength(2);
  });

  it("says nothing itself when the caller names the wait elsewhere", () => {
    render(<Skeleton data-testid="skeleton">{SHAPES}</Skeleton>);

    expect(screen.getByTestId("skeleton").textContent).toBe("");
  });

  it("keeps the caller's own class and attributes on its box", () => {
    render(
      <Skeleton className="wide" data-testid="skeleton" data-view="split">
        {SHAPES}
      </Skeleton>,
    );

    const skeleton = screen.getByTestId("skeleton");
    expect(skeleton.classList.contains("wide")).toBe(true);
    expect(skeleton.getAttribute("data-view")).toBe("split");
  });

  it("draws the shapes a second time, hidden, on the layer that shines", () => {
    render(<Skeleton data-testid="skeleton">{SHAPES}</Skeleton>);

    const shine = screen.getByTestId("skeleton-shine");
    const track = shine.children[0];
    expect(shine.parentElement).toBe(screen.getByTestId("skeleton"));
    expect(shine.getAttribute("aria-hidden")).toBe("true");
    expect(track?.getAttribute("data-layer")).toBe("shine");
    expect(track?.children).toHaveLength(2);
  });

  it("stays still when its caller turns the shine off", () => {
    render(
      <Skeleton data-testid="skeleton" shine={false}>
        {SHAPES}
      </Skeleton>,
    );

    expect(screen.queryByTestId("skeleton-shine")).toBeNull();
  });

  it("sweeps from the first paint, before script sets a phase", () => {
    expect(ROOT_CSS).toMatch(SWEEPS_BEFORE_SCRIPT);
  });

  it("stops in the stylesheet when the reader asks for reduced motion", () => {
    expect(ROOT_CSS).toMatch(REDUCED_MOTION_HIDES_SHINE);
  });

  it("mounts no shine when the reader asks for reduced motion", () => {
    stubReducedMotion(true);
    render(<Skeleton data-testid="skeleton">{SHAPES}</Skeleton>);

    expect(screen.getByTestId("skeleton")).toBeTruthy();
    expect(screen.queryByTestId("skeleton-shine")).toBeNull();
  });

  it("hydrates the server's shine, then drops it under reduced motion", async () => {
    stubReducedMotion(true);
    const element = <Skeleton>{SHAPES}</Skeleton>;
    const container = document.createElement("div");
    container.innerHTML = renderToString(element);
    document.body.append(container);
    const recoverable = vi.fn();
    const consoleError = vi.spyOn(console, "error");

    await act(async () => {
      hydrateRoot(container, element, { onRecoverableError: recoverable });
    });

    expect(recoverable).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-testid="skeleton-shine"]'),
    ).toBeNull();
    container.remove();
  });
});
