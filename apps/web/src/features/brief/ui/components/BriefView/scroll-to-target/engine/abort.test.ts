// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { armScrollAbort, isPageMovingInput } from "./abort";

describe("armScrollAbort", () => {
  it("stops listening once the remover runs", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    removeAbort();
    window.dispatchEvent(new Event("wheel"));
    window.dispatchEvent(new Event("keydown"));
    window.dispatchEvent(new Event("touchstart"));
    window.dispatchEvent(new Event("pointerdown"));

    expect(cancel).not.toHaveBeenCalled();
  });

  it("hands over the input that ended the scroll", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);
    const wheel = new Event("wheel");

    window.dispatchEvent(wheel);

    expect(cancel).toHaveBeenCalledExactlyOnceWith(wheel);
    removeAbort();
  });

  it("keeps the scroll through a press on steering chrome", () => {
    const cancel = vi.fn();
    const bar = document.createElement("div");
    bar.dataset["scrollSteering"] = "";
    const step = bar.appendChild(document.createElement("button"));
    document.body.append(bar);
    const removeAbort = armScrollAbort(cancel);

    step.dispatchEvent(new Event("touchstart", { bubbles: true }));
    step.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(cancel).not.toHaveBeenCalled();

    step.dispatchEvent(new Event("touchmove", { bubbles: true }));
    expect(cancel).toHaveBeenCalledOnce();
    removeAbort();
    bar.remove();
  });

  it("gives way to a wheel over steering chrome", () => {
    const cancel = vi.fn();
    const bar = document.createElement("div");
    bar.dataset["scrollSteering"] = "";
    document.body.append(bar);
    const removeAbort = armScrollAbort(cancel);

    bar.dispatchEvent(new Event("wheel", { bubbles: true }));

    expect(cancel).toHaveBeenCalledOnce();
    removeAbort();
    bar.remove();
  });

  it("gives way to a key pressed on a steering button", () => {
    const cancel = vi.fn();
    const bar = document.createElement("div");
    bar.dataset["scrollSteering"] = "";
    const step = bar.appendChild(document.createElement("button"));
    document.body.append(bar);
    const removeAbort = armScrollAbort(cancel);

    step.dispatchEvent(new Event("keydown", { bubbles: true }));

    expect(cancel).toHaveBeenCalledOnce();
    removeAbort();
    bar.remove();
  });

  it("keeps the scroll through a chunk key, held or pressed again", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", repeat: true }),
    );
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }));
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "J", shiftKey: true }),
    );

    expect(cancel).not.toHaveBeenCalled();
    removeAbort();
  });

  it("keeps the scroll through a modifier key pressed by itself", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    for (const key of ["Shift", "Control", "Alt", "Meta"]) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    }

    expect(cancel).not.toHaveBeenCalled();
    removeAbort();
  });

  it("keeps the scroll through the panel key, unless Shift is held", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "S" }));
    expect(cancel).not.toHaveBeenCalled();

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "S", shiftKey: true }),
    );
    expect(cancel).toHaveBeenCalledOnce();
    removeAbort();
  });

  it("gives way to a chunk key the page shortcuts never hear", () => {
    const cancel = vi.fn();
    const field = document.body.appendChild(document.createElement("textarea"));
    const removeAbort = armScrollAbort(cancel);

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", ctrlKey: true }),
    );
    expect(cancel).toHaveBeenCalledTimes(1);

    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", bubbles: true }),
    );
    expect(cancel).toHaveBeenCalledTimes(2);
    removeAbort();
    field.remove();
  });

  it("gives way to any other key", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));

    expect(cancel).toHaveBeenCalledTimes(2);
    removeAbort();
  });

  it("gives way to a press anywhere else", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    document.body.dispatchEvent(new Event("touchstart", { bubbles: true }));

    expect(cancel).toHaveBeenCalledOnce();
    removeAbort();
  });
});

describe("isPageMovingInput", () => {
  it.each(["wheel", "touchstart", "touchmove", "pointerdown", "popstate"])(
    "counts a %s as the reader moving the page",
    (type) => {
      expect(isPageMovingInput(new Event(type))).toBe(true);
    },
  );

  it.each(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Tab"])(
    "counts the %s key as the reader moving the page",
    (key) => {
      const press = new KeyboardEvent("keydown", { key });

      expect(isPageMovingInput(press)).toBe(true);
    },
  );

  it("counts Space, with Shift or without, as the reader moving the page", () => {
    const down = new KeyboardEvent("keydown", { key: " " });
    const up = new KeyboardEvent("keydown", { key: " ", shiftKey: true });

    expect(isPageMovingInput(down)).toBe(true);
    expect(isPageMovingInput(up)).toBe(true);
  });

  it.each(["Escape", "Enter", "z", "?"])(
    "counts the %s key as moving nothing",
    (key) => {
      const press = new KeyboardEvent("keydown", { key });

      expect(isPageMovingInput(press)).toBe(false);
    },
  );
});
