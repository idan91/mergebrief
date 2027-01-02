// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  HARDWARE_KEYBOARD_ATTRIBUTE,
  readHardwareKeyboardUsed,
  subscribeHardwareKeyboard,
  watchHardwareKeyboard,
} from "./hardware-keyboard";

function startWatch(): void {
  const stop = watchHardwareKeyboard();
  onTestFinished(() => {
    stop();
  });
}

function addField(): HTMLInputElement {
  const field = document.createElement("input");
  document.body.append(field);
  onTestFinished(() => {
    field.remove();
  });
  return field;
}

function isRootMarked(): boolean {
  return document.documentElement.hasAttribute(HARDWARE_KEYBOARD_ATTRIBUTE);
}

describe("the hardware keyboard watch", () => {
  it("knows of no keyboard before a key is pressed", () => {
    startWatch();

    expect(readHardwareKeyboardUsed()).toBe(false);
    expect(isRootMarked()).toBe(false);
  });

  it("marks the page once a key is pressed outside a text field", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeHardwareKeyboard(onChange);
    onTestFinished(unsubscribe);
    startWatch();

    fireEvent.keyDown(document.body, { key: "Tab" });

    expect(readHardwareKeyboardUsed()).toBe(true);
    expect(isRootMarked()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does not take typing in a field for a real keyboard", () => {
    startWatch();

    fireEvent.keyDown(addField(), { key: "a" });

    expect(readHardwareKeyboardUsed()).toBe(false);
    expect(isRootMarked()).toBe(false);
  });

  it("sees the key even when a handler stops it on the way up", () => {
    startWatch();
    const button = document.createElement("button");
    button.addEventListener("keydown", (event) => event.stopPropagation());
    document.body.append(button);
    onTestFinished(() => {
      button.remove();
    });

    fireEvent.keyDown(button, { key: "?" });

    expect(readHardwareKeyboardUsed()).toBe(true);
  });

  it("forgets the keyboard when the watch stops", () => {
    const stop = watchHardwareKeyboard();
    fireEvent.keyDown(document.body, { key: "j" });

    stop();

    expect(readHardwareKeyboardUsed()).toBe(false);
    expect(isRootMarked()).toBe(false);
  });

  it("ignores keys pressed while nothing watches", () => {
    fireEvent.keyDown(document.body, { key: "j" });

    expect(readHardwareKeyboardUsed()).toBe(false);
  });
});
