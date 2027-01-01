import { describe, expect, it } from "vitest";

import { createBriefViewStore, type BriefViewSeed } from "./store";

const DEFAULT_OPEN_IDS = ["chunk-a", "chunk-b"];
const LARGE_IDS = ["chunk-large"];
const EVERY_ID = [...DEFAULT_OPEN_IDS, ...LARGE_IDS];

function createStore(seed: Partial<BriefViewSeed> = {}) {
  return createBriefViewStore({
    openChunkIds: DEFAULT_OPEN_IDS,
    focusMode: false,
    ...seed,
  });
}

describe("the Brief view store's chunks on a phone", () => {
  it("starts every default chunk open unless the seed closes the code", () => {
    const { openChunks, pageClosedChunks, codePending } =
      createStore().getState();

    expect(openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(pageClosedChunks.size).toBe(0);
    expect(codePending).toBe(false);
  });

  it("remembers that the page closed the large chunks on any screen", () => {
    const { openChunks, pageClosedChunks } = createStore({
      largeChunkIds: LARGE_IDS,
    }).getState();

    expect(openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(pageClosedChunks).toEqual(new Set(LARGE_IDS));
  });

  it("keeps the large chunks among the page's closes when a phone settles", () => {
    const store = createStore({ largeChunkIds: LARGE_IDS, codePending: true });

    store.getState().actions.settlePhoneCode(true);

    expect(store.getState().pageClosedChunks).toEqual(new Set(EVERY_ID));
  });

  it("forgets the page closed a large chunk once the reader closes it", () => {
    const store = createStore({ largeChunkIds: LARGE_IDS });

    store.getState().actions.closeChunks(LARGE_IDS);

    expect(store.getState().pageClosedChunks.size).toBe(0);
  });

  it("starts closed and remembers that the page closed the chunks", () => {
    const { openChunks, pageClosedChunks } = createStore({
      codeClosed: true,
    }).getState();

    expect(openChunks.size).toBe(0);
    expect(pageClosedChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("closes the server's open chunks when a phone settles", () => {
    const store = createStore({ codePending: true });

    store.getState().actions.settlePhoneCode(true);

    expect(store.getState().codePending).toBe(false);
    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().pageClosedChunks).toEqual(
      new Set(DEFAULT_OPEN_IDS),
    );
  });

  it("leaves the chunks open when a wide screen settles", () => {
    const store = createStore({ codePending: true });
    const before = store.getState().openChunks;

    store.getState().actions.settlePhoneCode(false);

    expect(store.getState().codePending).toBe(false);
    expect(store.getState().openChunks).toBe(before);
  });

  it("opens the large chunks when a phone that shows all code settles", () => {
    const store = createStore({ largeChunkIds: LARGE_IDS, codeShown: true });

    store.getState().actions.settlePhoneCode(true);

    expect(store.getState().openChunks).toEqual(new Set(EVERY_ID));
    expect(store.getState().pageClosedChunks.size).toBe(0);
  });

  it("keeps the large chunks closed when a wide screen settles", () => {
    const store = createStore({ largeChunkIds: LARGE_IDS, codeShown: true });

    store.getState().actions.settlePhoneCode(false);

    expect(store.getState().openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("starts the server's large chunks open for a reader who shows code", () => {
    const { openChunks, pageClosedChunks, largeCodePending } = createStore({
      largeChunkIds: LARGE_IDS,
      codeShown: true,
      largeCodePending: true,
    }).getState();

    expect(openChunks).toEqual(new Set(EVERY_ID));
    expect(pageClosedChunks.size).toBe(0);
    expect(largeCodePending).toBe(true);
  });

  it("closes the server's open large chunks when a wide screen settles", () => {
    const store = createStore({
      largeChunkIds: LARGE_IDS,
      codeShown: true,
      largeCodePending: true,
    });

    store.getState().actions.settlePhoneCode(false);

    expect(store.getState().largeCodePending).toBe(false);
    expect(store.getState().openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(store.getState().pageClosedChunks).toEqual(new Set(LARGE_IDS));
  });

  it("keeps the server's open large chunks when a phone settles", () => {
    const store = createStore({
      largeChunkIds: LARGE_IDS,
      codeShown: true,
      largeCodePending: true,
    });

    store.getState().actions.settlePhoneCode(true);

    expect(store.getState().largeCodePending).toBe(false);
    expect(store.getState().openChunks).toEqual(new Set(EVERY_ID));
    expect(store.getState().pageClosedChunks.size).toBe(0);
  });

  it("settles once: a later call leaves a large chunk the reader closed", () => {
    const store = createStore({ largeChunkIds: LARGE_IDS, codeShown: true });
    const { actions } = store.getState();
    actions.settlePhoneCode(true);
    actions.closeChunks(LARGE_IDS);

    actions.settlePhoneCode(true);

    expect(store.getState().openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("settles once: a later call leaves a chunk the reader opened", () => {
    const store = createStore({ codeClosed: true });
    const { actions } = store.getState();
    actions.updateOpenChunks((current) => new Set(current).add("chunk-a"));

    actions.settlePhoneCode(true);

    expect(store.getState().openChunks).toEqual(new Set(["chunk-a"]));
  });

  it("forgets the page closed a chunk once it opens", () => {
    const store = createStore({ codeClosed: true });
    const { actions } = store.getState();

    actions.updateOpenChunks((current) => new Set(current).add("chunk-a"));
    actions.updateOpenChunks(() => new Set());

    expect(store.getState().pageClosedChunks).toEqual(new Set(["chunk-b"]));
  });

  it("forgets the page closed a chunk once the reader closes it", () => {
    const store = createStore({ codeClosed: true });

    store.getState().actions.closeChunks(["chunk-a"]);

    expect(store.getState().pageClosedChunks).toEqual(new Set(["chunk-b"]));
  });

  it("closes the chunks the reader names and leaves the rest open", () => {
    const store = createStore();

    store.getState().actions.closeChunks(["chunk-a"]);

    expect(store.getState().openChunks).toEqual(new Set(["chunk-b"]));
    expect(store.getState().pageClosedChunks.size).toBe(0);
  });

  it("opens every default chunk and keeps one the reader had open", () => {
    const store = createStore({ codeClosed: true });
    const { actions } = store.getState();
    actions.updateOpenChunks((current) => new Set(current).add("chunk-large"));

    actions.setPhoneCodeShown(true, undefined);

    expect(store.getState().openChunks).toEqual(
      new Set(["chunk-large", ...DEFAULT_OPEN_IDS]),
    );
    expect(store.getState().pageClosedChunks.size).toBe(0);
  });

  it("opens the large chunks with the rest when the reader shows all code", () => {
    const store = createStore({ codeClosed: true, largeChunkIds: LARGE_IDS });

    store.getState().actions.setPhoneCodeShown(true, undefined);

    expect(store.getState().openChunks).toEqual(new Set(EVERY_ID));
  });

  it("closes the large chunks with the rest when the reader hides all code", () => {
    const store = createStore({ codeClosed: true, largeChunkIds: LARGE_IDS });
    const { actions } = store.getState();
    actions.setPhoneCodeShown(true, undefined);

    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().pageClosedChunks).toEqual(new Set(EVERY_ID));
  });

  it("ends on then off where a phone that never showed code starts", () => {
    const seed = { largeChunkIds: LARGE_IDS, codeClosed: true };
    const untouched = createStore(seed).getState();
    const store = createStore(seed);
    const { actions } = store.getState();

    actions.setPhoneCodeShown(true, undefined);
    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks).toEqual(untouched.openChunks);
    expect(store.getState().pageClosedChunks).toEqual(
      untouched.pageClosedChunks,
    );
  });

  it("closes every chunk but the one showing an open composer", () => {
    const store = createStore();

    store.getState().actions.setPhoneCodeShown(false, "chunk-b");

    expect(store.getState().openChunks).toEqual(new Set(["chunk-b"]));
    expect(store.getState().pageClosedChunks).toEqual(new Set(["chunk-a"]));
  });

  it("closes a composer's chunk too when the reader had closed it", () => {
    const store = createStore();
    const { actions } = store.getState();
    actions.updateOpenChunks(() => new Set(["chunk-a"]));

    actions.setPhoneCodeShown(false, "chunk-b");

    expect(store.getState().openChunks.size).toBe(0);
  });

  it("leaves a chunk the reader closed out of the page's own closes", () => {
    const store = createStore();
    const { actions } = store.getState();
    actions.closeChunks(["chunk-a"]);

    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().pageClosedChunks).toEqual(new Set(["chunk-b"]));
  });
});
