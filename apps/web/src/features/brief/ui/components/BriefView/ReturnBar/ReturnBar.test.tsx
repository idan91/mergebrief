// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReturnBar } from ".";

const NAME = "Back to explanation Find a flag by its ID";

let reportInView: ((isIntersecting: boolean) => void) | undefined;
const observe = vi.fn();

class StubIntersectionObserver {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    reportInView = (isIntersecting) => {
      act(() => callback([{ isIntersecting }]));
    };
  }
  observe = observe;
  disconnect(): void {}
}

function renderBar(raised = false) {
  const opener = document.createElement("button");
  const onReturn = vi.fn();
  render(
    <ReturnBar
      opener={opener}
      raised={raised}
      title="Find a flag by its `ID`"
      onReturn={onReturn}
    />,
  );
  return { opener, onReturn, bar: screen.getByTestId("return-bar") };
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", StubIntersectionObserver);
});

afterEach(() => {
  cleanup();
  observe.mockClear();
  vi.unstubAllGlobals();
});

describe("ReturnBar", () => {
  it("stays hidden until the link that opened the code is off screen", () => {
    const { bar, opener } = renderBar();

    expect(observe).toHaveBeenCalledWith(opener);
    expect(bar.dataset["state"]).toBe("hidden");

    reportInView?.(false);
    expect(bar.dataset["state"]).toBe("visible");
  });

  it("hides again when the reviewer scrolls back to the link", () => {
    const { bar } = renderBar();

    reportInView?.(false);
    reportInView?.(true);

    expect(bar.dataset["state"]).toBe("hidden");
  });

  it("returns on a click", () => {
    const { onReturn } = renderBar();

    reportInView?.(false);
    fireEvent.click(screen.getByRole("button", { name: NAME }));

    expect(onReturn).toHaveBeenCalledOnce();
  });

  it("makes room for a toast", () => {
    const { bar } = renderBar(true);

    expect(bar.dataset["raised"]).toBe("true");
  });
});
