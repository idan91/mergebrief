// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { armScrollAbort } from "./abort";

const STEERED_BY_CHUNK_KEYS = { steeredByChunkKeys: true };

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

  it("gives way to a chunk key and a bare modifier unless told otherwise", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }));
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "J", shiftKey: true }),
    );
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));

    expect(cancel).toHaveBeenCalledTimes(4);
    removeAbort();
  });

  it("keeps a scroll the chunk keys steer through a chunk key", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel, STEERED_BY_CHUNK_KEYS);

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

  it("keeps a scroll the chunk keys steer through a bare modifier", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel, STEERED_BY_CHUNK_KEYS);

    for (const key of ["Shift", "Control", "Alt", "Meta"]) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key }));
    }

    expect(cancel).not.toHaveBeenCalled();
    removeAbort();
  });

  it("gives way to a chunk key the page shortcuts never hear", () => {
    const cancel = vi.fn();
    const field = document.body.appendChild(document.createElement("textarea"));
    const removeAbort = armScrollAbort(cancel, STEERED_BY_CHUNK_KEYS);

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

  it("gives way to any other key when the chunk keys steer the scroll", () => {
    const cancel = vi.fn();
    const removeAbort = armScrollAbort(cancel, STEERED_BY_CHUNK_KEYS);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(cancel).toHaveBeenCalledTimes(4);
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
