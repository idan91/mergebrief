// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAST_FILE_HEIGHT_PROPERTY } from "./consts";
import { trackLastFileHeight } from "./utils";

const SHORT_FILE_PX = 104;
const TALL_FILE_PX = 668;

let watched: Element | undefined;
let reportResize: (() => void) | undefined;

class StubResizeObserver {
  constructor(callback: () => void) {
    reportResize = callback;
  }
  observe(target: Element): void {
    watched = target;
  }
  disconnect(): void {
    watched = undefined;
  }
}

interface ProbeProps {
  paths: readonly string[];
  /** The last file is open, its lines drawn under its row. */
  lastOpen?: boolean;
}

function Probe({ paths, lastOpen = false }: ProbeProps) {
  return (
    <div data-testid="box">
      {paths.length === 0 ? null : (
        <ul ref={trackLastFileHeight}>
          {paths.map((path) => (
            <li key={path}>
              {path}
              {lastOpen && path === paths.at(-1) ? <div>lines</div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function stubHeight(file: Element, height: number): void {
  vi.spyOn(file, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 0, height),
  );
}

function readPublishedHeight(): string {
  return screen
    .getByTestId("box")
    .style.getPropertyValue(LAST_FILE_HEIGHT_PROPERTY);
}

/** A list's rows change in a microtask; the watcher hears of it there. */
async function settleRows(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StubResizeObserver);
});

afterEach(() => {
  cleanup();
  watched = undefined;
  reportResize = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("trackLastFileHeight", () => {
  it("publishes the last file's height on the box that holds the list", () => {
    render(<Probe paths={["src/a.ts", "src/b.ts"]} />);
    const last = screen.getByText("src/b.ts");
    stubHeight(last, TALL_FILE_PX);

    reportResize?.();

    expect(watched).toBe(last);
    expect(readPublishedHeight()).toBe(`${TALL_FILE_PX}px`);
  });

  it("follows the file a filter leaves last", async () => {
    const { rerender } = render(<Probe paths={["src/a.ts", "src/b.ts"]} />);
    stubHeight(screen.getByText("src/b.ts"), TALL_FILE_PX);
    reportResize?.();

    rerender(<Probe paths={["src/a.ts"]} />);
    await settleRows();
    const last = screen.getByText("src/a.ts");
    stubHeight(last, SHORT_FILE_PX);
    reportResize?.();

    expect(watched).toBe(last);
    expect(readPublishedHeight()).toBe(`${SHORT_FILE_PX}px`);
  });

  it("counts a last file again as soon as it closes, with no resize heard", async () => {
    const { rerender } = render(<Probe lastOpen paths={["src/a.ts"]} />);
    const last = screen.getByText("src/a.ts");
    stubHeight(last, TALL_FILE_PX);
    reportResize?.();

    stubHeight(last, SHORT_FILE_PX);
    rerender(<Probe paths={["src/a.ts"]} />);
    await settleRows();

    expect(readPublishedHeight()).toBe(`${SHORT_FILE_PX}px`);
  });

  it("measures a changed last file with the room back at its widest", async () => {
    const { rerender } = render(<Probe lastOpen paths={["src/a.ts"]} />);
    const last = screen.getByText("src/a.ts");
    stubHeight(last, TALL_FILE_PX);
    reportResize?.();
    const heightsAtMeasure: string[] = [];
    vi.spyOn(last, "getBoundingClientRect").mockImplementation(() => {
      heightsAtMeasure.push(readPublishedHeight());
      return new DOMRect(0, 0, 0, SHORT_FILE_PX);
    });

    rerender(<Probe paths={["src/a.ts"]} />);
    await settleRows();

    expect(heightsAtMeasure).toEqual([""]);
  });

  it("counts the file a filter leaves last with no resize heard", async () => {
    const { rerender } = render(<Probe paths={["src/a.ts", "src/b.ts"]} />);
    stubHeight(screen.getByText("src/b.ts"), TALL_FILE_PX);
    reportResize?.();

    stubHeight(screen.getByText("src/a.ts"), SHORT_FILE_PX);
    rerender(<Probe paths={["src/a.ts"]} />);
    await settleRows();

    expect(readPublishedHeight()).toBe(`${SHORT_FILE_PX}px`);
  });

  it("takes the height back when the list leaves", () => {
    const { rerender } = render(<Probe paths={["src/a.ts"]} />);
    stubHeight(screen.getByText("src/a.ts"), TALL_FILE_PX);
    reportResize?.();

    rerender(<Probe paths={[]} />);

    expect(readPublishedHeight()).toBe("");
    expect(watched).toBeUndefined();
  });
});
