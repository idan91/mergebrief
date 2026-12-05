// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { findLandedControl } from "./utils";

describe("findLandedControl", () => {
  function makeToolbar(markup: string): HTMLElement {
    const list = document.createElement("div");
    list.innerHTML = markup;
    document.body.append(list);
    return list;
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("finds the landed control standing where the held one stood", () => {
    const loading = makeToolbar(
      '<span data-control="view"><button>Split</button></span>',
    );
    const landed = makeToolbar(
      '<span data-control="view"><button>Split</button></span><button data-control="fold">Fold</button>',
    );
    const held = loading.querySelector("button");

    expect(held === null ? null : findLandedControl(landed, held)).toBe(
      landed.querySelector("button"),
    );
  });

  it("finds a landed control that carries its own name", () => {
    const loading = makeToolbar('<button data-control="fold">Fold</button>');
    const landed = makeToolbar(
      '<span data-control="view"><button>Split</button></span><button data-control="fold">Fold</button>',
    );
    const held = loading.querySelector("button");

    expect(held === null ? null : findLandedControl(landed, held)).toBe(
      landed.querySelector('[data-control="fold"]'),
    );
  });

  it("falls back to the list when the held control did not land", () => {
    const loading = makeToolbar('<button data-control="fold">Fold</button>');
    const landed = makeToolbar("<p>No file</p>");
    const held = loading.querySelector("button");

    expect(held === null ? null : findLandedControl(landed, held)).toBe(landed);
  });

  it("names nothing for a held element that is no toolbar control", () => {
    const loading = makeToolbar('<input type="search" />');
    const landed = makeToolbar('<button data-control="fold">Fold</button>');
    const held = loading.querySelector("input");

    expect(held === null ? null : findLandedControl(landed, held)).toBeNull();
  });

  it("names nothing when no list landed", () => {
    const loading = makeToolbar('<button data-control="fold">Fold</button>');
    const held = loading.querySelector("button");

    expect(held === null ? null : findLandedControl(null, held)).toBeNull();
  });
});
