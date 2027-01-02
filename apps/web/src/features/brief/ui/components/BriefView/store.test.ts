import { describe, expect, it } from "vitest";

import { createBriefViewStore, type BriefViewSeed } from "./store";
import type { ChunkViewportDefaults } from "./types";

const DEFAULT_OPEN_IDS = ["chunk-a", "chunk-b"];
const LARGE_IDS = ["chunk-large"];
const EVERY_ID = [...DEFAULT_OPEN_IDS, ...LARGE_IDS];
const PHONE_SEED = { largeChunkIds: LARGE_IDS, onPhone: true };
const WIDE_SEED = { largeChunkIds: LARGE_IDS };
const SERVER_SEED = { largeChunkIds: LARGE_IDS, viewportPending: true };

function createStore(seed: Partial<BriefViewSeed> = {}) {
  return createBriefViewStore({
    openChunkIds: DEFAULT_OPEN_IDS,
    focusMode: false,
    ...seed,
  });
}

function readScreen(
  onPhone: boolean,
  overrides: Partial<ChunkViewportDefaults> = {},
): ChunkViewportDefaults {
  return {
    onPhone,
    viewedChunkIds: new Set(),
    holdsChunk: () => false,
    ...overrides,
  };
}

function addChunk(chunkId: string) {
  return (current: ReadonlySet<string>) => new Set(current).add(chunkId);
}

function dropChunk(chunkId: string) {
  return (current: ReadonlySet<string>) =>
    new Set([...current].filter((id) => id !== chunkId));
}

describe("the Brief view store's starting chunks", () => {
  it("opens every chunk but the large ones on a wide screen", () => {
    const state = createStore(WIDE_SEED).getState();

    expect(state.openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(state.readerSetChunks.size).toBe(0);
    expect(state.codePending).toBe(false);
  });

  it("starts a phone closed", () => {
    expect(createStore(PHONE_SEED).getState().openChunks.size).toBe(0);
  });

  it("starts a phone that shows all code open but for the large chunks", () => {
    const { openChunks } = createStore({
      ...PHONE_SEED,
      codeShown: true,
    }).getState();

    expect(openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("renders the server's chunks as a wide screen has them, marked", () => {
    const state = createStore(SERVER_SEED).getState();

    expect(state.openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(state.codePending).toBe(true);
  });

  it("leaves the server's large chunks closed for a reader who shows code", () => {
    const state = createStore({ ...SERVER_SEED, codeShown: true }).getState();

    expect(state.openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(state.codePending).toBe(false);
  });
});

describe("the Brief view store at the viewport's first read", () => {
  it("closes the server's open chunks on a phone", () => {
    const store = createStore(SERVER_SEED);

    store.getState().actions.followViewport(readScreen(true));

    expect(store.getState().codePending).toBe(false);
    expect(store.getState().openChunks.size).toBe(0);
  });

  it("leaves the server's open chunks as they are on a wide screen", () => {
    const store = createStore(SERVER_SEED);
    const before = store.getState().openChunks;

    store.getState().actions.followViewport(readScreen(false));

    expect(store.getState().codePending).toBe(false);
    expect(store.getState().openChunks).toBe(before);
  });

  it("moves nothing on a phone that shows all code: large chunks stay shut", () => {
    const store = createStore({ ...SERVER_SEED, codeShown: true });
    const before = store.getState().openChunks;

    store.getState().actions.followViewport(readScreen(true));

    expect(before).toEqual(new Set(DEFAULT_OPEN_IDS));
    expect(store.getState().openChunks).toBe(before);
  });
});

describe("the Brief view store when the screen crosses the breakpoint", () => {
  it("opens the chunks a phone closed when the screen turns wide", () => {
    const store = createStore(PHONE_SEED);

    store.getState().actions.followViewport(readScreen(false));

    expect(store.getState().openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("closes a wide screen's open chunks when it narrows to a phone", () => {
    const store = createStore(WIDE_SEED);

    store.getState().actions.followViewport(readScreen(true));

    expect(store.getState().openChunks.size).toBe(0);
  });

  it("keeps what the reader opened and closed through both crossings", () => {
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(addChunk("chunk-large"));
    actions.followViewport(readScreen(false));
    actions.updateOpenChunks(dropChunk("chunk-a"));

    actions.followViewport(readScreen(true));
    const onPhone = store.getState().openChunks;
    actions.followViewport(readScreen(false));

    expect(onPhone).toEqual(new Set(["chunk-large"]));
    expect(store.getState().openChunks).toEqual(
      new Set(["chunk-b", "chunk-large"]),
    );
  });

  it("never opens a chunk marked Viewed", () => {
    const store = createStore(PHONE_SEED);
    const viewedChunkIds = new Set(["chunk-a"]);
    const wideScreen = readScreen(false, { viewedChunkIds });

    store.getState().actions.followViewport(wideScreen);

    expect(store.getState().openChunks).toEqual(new Set(["chunk-b"]));
  });

  it("leaves open the chunk that holds focus or an open composer", () => {
    const store = createStore(WIDE_SEED);
    const holdsChunk = (chunkId: string) => chunkId === "chunk-b";
    const phone = readScreen(true, { holdsChunk });

    store.getState().actions.followViewport(phone);

    expect(store.getState().openChunks).toEqual(new Set(["chunk-b"]));
  });

  it("keeps the large chunks the switch opened through both crossings", () => {
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();
    actions.setPhoneCodeShown(true, undefined);

    actions.followViewport(readScreen(true));
    const onPhone = store.getState().openChunks;
    actions.followViewport(readScreen(false));
    const onWideScreen = store.getState().openChunks;
    actions.followViewport(readScreen(true));

    expect(onPhone).toEqual(new Set(EVERY_ID));
    expect(onWideScreen).toEqual(new Set(EVERY_ID));
    expect(store.getState().openChunks).toEqual(new Set(EVERY_ID));
  });

  it("leaves a large chunk closed on a phone whose switch was on already", () => {
    const store = createStore({ ...WIDE_SEED, codeShown: true });
    const { actions } = store.getState();

    actions.followViewport(readScreen(true));

    expect(store.getState().openChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });
});

describe("the Brief view store's record of what the reader set", () => {
  it("records every chunk the reader opens or closes", () => {
    const store = createStore(WIDE_SEED);
    const readerPick = () => new Set(["chunk-a", "chunk-large"]);

    store.getState().actions.updateOpenChunks(readerPick);

    expect(store.getState().readerSetChunks).toEqual(
      new Set(["chunk-b", "chunk-large"]),
    );
  });

  it("makes a bulk close the reader's for the chunks already closed too", () => {
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(addChunk("chunk-a"));

    actions.closeChunks(DEFAULT_OPEN_IDS);

    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().readerSetChunks).toEqual(new Set(DEFAULT_OPEN_IDS));
  });

  it("hands a chunk its Viewed mark closed back to the page", () => {
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(addChunk("chunk-a"));

    actions.closeMarkedChunk("chunk-a");

    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().readerSetChunks.size).toBe(0);
  });

  it("leaves a chunk the reader closed theirs when it is marked Viewed", () => {
    const store = createStore(WIDE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(dropChunk("chunk-a"));

    actions.closeMarkedChunk("chunk-a");

    expect(store.getState().readerSetChunks).toEqual(new Set(["chunk-a"]));
  });
});

describe("the Brief view store's Show all code switch", () => {
  it("opens every chunk, the large ones too, whatever the reader closed", () => {
    const store = createStore(WIDE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(dropChunk("chunk-a"));

    actions.setPhoneCodeShown(true, undefined);

    expect(store.getState().openChunks).toEqual(new Set(EVERY_ID));
    expect(store.getState().readerSetChunks).toEqual(new Set(LARGE_IDS));
  });

  it("closes the large chunks with the rest when the reader hides all code", () => {
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();
    actions.setPhoneCodeShown(true, undefined);

    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks.size).toBe(0);
  });

  it("ends on then off where a phone that never showed code starts", () => {
    const untouched = createStore(PHONE_SEED).getState();
    const store = createStore(PHONE_SEED);
    const { actions } = store.getState();

    actions.setPhoneCodeShown(true, undefined);
    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks).toEqual(untouched.openChunks);
    expect(store.getState().readerSetChunks).toEqual(untouched.readerSetChunks);
    expect(store.getState().codeShown).toBe(untouched.codeShown);
  });

  it("closes every chunk but the one showing an open composer", () => {
    const store = createStore(WIDE_SEED);

    store.getState().actions.setPhoneCodeShown(false, "chunk-b");

    expect(store.getState().openChunks).toEqual(new Set(["chunk-b"]));
  });

  it("closes a composer's chunk too when the reader had closed it", () => {
    const store = createStore(WIDE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(dropChunk("chunk-b"));

    actions.setPhoneCodeShown(false, "chunk-b");

    expect(store.getState().openChunks.size).toBe(0);
  });

  it("keeps a chunk the reader closed theirs when all code is hidden", () => {
    const store = createStore(WIDE_SEED);
    const { actions } = store.getState();
    actions.updateOpenChunks(dropChunk("chunk-a"));

    actions.setPhoneCodeShown(false, undefined);

    expect(store.getState().openChunks.size).toBe(0);
    expect(store.getState().readerSetChunks).toEqual(new Set(["chunk-a"]));
  });
});
