// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { focusMainContent, isFocusLost, MAIN_CONTENT_ID } from "./main-content";

afterEach(() => {
  document.body.replaceChildren();
});

describe("isFocusLost", () => {
  it("reads focus on the body, or on nothing, as lost", () => {
    expect(isFocusLost(document.body)).toBe(true);
    expect(isFocusLost(null)).toBe(true);
  });

  it("reads focus on an element the page still holds as kept", () => {
    const button = document.createElement("button");
    document.body.append(button);

    expect(isFocusLost(button)).toBe(false);
  });

  it("reads focus on an element the last page took with it as lost", () => {
    const button = document.createElement("button");

    expect(isFocusLost(button)).toBe(true);
  });
});

describe("focusMainContent", () => {
  it("moves focus to the main content", () => {
    const main = document.createElement("main");
    main.id = MAIN_CONTENT_ID;
    main.tabIndex = -1;
    document.body.append(main);

    focusMainContent();

    expect(document.activeElement).toBe(main);
  });
});
