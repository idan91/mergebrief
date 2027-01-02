import { describe, expect, it } from "vitest";

import { createExpansionStore } from "./useExpansion";

describe("hunk edge expansion store", () => {
  it("records the lines an edge just read", () => {
    const store = createExpansionStore();

    store
      .getState()
      .actions.expandEdge("chunk-a:3:down", { start: 2, end: 21 }, "src/a.ts");

    expect(store.getState().expandedEdges.get("chunk-a:3:down")).toEqual({
      range: { start: 2, end: 21 },
      ranges: [{ start: 2, end: 21 }],
    });
  });

  it("widens an edge that has already expanded once", () => {
    const store = createExpansionStore();
    const actions = store.getState().actions;

    actions.expandEdge("chunk-a:3:down", { start: 2, end: 21 }, "src/a.ts");
    actions.expandEdge("chunk-a:3:down", { start: 22, end: 41 }, "src/a.ts");

    expect(store.getState().expandedEdges.get("chunk-a:3:down")).toEqual({
      range: { start: 2, end: 41 },
      ranges: [
        { start: 2, end: 21 },
        { start: 22, end: 41 },
      ],
    });
  });

  it("keeps the file end a read named when a later read names none", () => {
    const store = createExpansionStore();
    const actions = store.getState().actions;

    actions.expandEdge("chunk-a:3:down", { start: 2, end: 21 }, "src/a.ts", 60);
    actions.expandEdge("chunk-b:9:up", { start: 30, end: 49 }, "src/a.ts");

    expect(store.getState().fileEnds.get("src/a.ts")).toBe(60);
  });
});
