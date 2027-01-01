// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { briefFixture } from "@web/features/brief/test-utils";
import {
  ReviewSessionProvider,
  useCreateReviewFlowStore,
} from "@web/features/review/session";
import { MOBILE_QUERY } from "@web/hooks/useMobileViewport";
import { resetMediaQueries, setMediaQueryMatches } from "@web/test/setup";
import { buildBriefViewModel } from "../../../../model/utils/view-model";
import {
  createBriefViewStore,
  type BriefViewSeed,
  type BriefViewStore,
} from "../store";
import {
  createReadingPositionStore,
  type ReadingPositionStore,
} from "./reading-position";
import { useViewportCode } from "./useViewportCode";

const BRIEF_ID = "fixture-brief";
const GROUP_ID = "g1";
const ORDINARY_IDS = ["chunk-a", "chunk-b"];
const LARGE_ID = "chunk-large";
const model = buildBriefViewModel(briefFixture);

interface SessionWrapperProps {
  children: ReactNode;
}

function SessionWrapper({ children }: SessionWrapperProps) {
  return (
    <ReviewSessionProvider briefId={BRIEF_ID} model={model}>
      {children}
    </ReviewSessionProvider>
  );
}

function createViewStore(seed: Partial<BriefViewSeed>): BriefViewStore {
  return createBriefViewStore({
    openChunkIds: ORDINARY_IDS,
    largeChunkIds: [LARGE_ID],
    focusMode: false,
    ...seed,
  });
}

function createPositionOn(chunkId: string): ReadingPositionStore {
  const readingPosition = createReadingPositionStore();
  readingPosition.getState().actions.setActive(chunkId, GROUP_ID);
  return readingPosition;
}

function renderViewportCode(
  viewStore: BriefViewStore,
  readingPosition: ReadingPositionStore,
) {
  return renderHook(
    () => {
      const flowStore = useCreateReviewFlowStore(BRIEF_ID);
      useViewportCode({ viewStore, flowStore, readingPosition });
    },
    { wrapper: SessionWrapper },
  );
}

function setPhoneScreen(onPhone: boolean) {
  act(() => setMediaQueryMatches(MOBILE_QUERY, onPhone));
}

afterEach(() => resetMediaQueries());

describe("useViewportCode with focus outside every chunk", () => {
  it("keeps the read-through's chunk open when the screen narrows", () => {
    const viewStore = createViewStore({ focusMode: true });
    renderViewportCode(viewStore, createPositionOn("chunk-a"));

    setPhoneScreen(true);

    expect(viewStore.getState().readerSetChunks.size).toBe(0);
    expect(viewStore.getState().openChunks).toEqual(new Set(["chunk-a"]));
  });

  it("keeps the read-through's large chunk open when a phone widens", () => {
    setMediaQueryMatches(MOBILE_QUERY, true);
    const viewStore = createViewStore({
      focusMode: true,
      onPhone: true,
      codeShown: true,
    });
    renderViewportCode(viewStore, createPositionOn(LARGE_ID));

    setPhoneScreen(false);

    expect(viewStore.getState().openChunks).toEqual(
      new Set([...ORDINARY_IDS, LARGE_ID]),
    );
  });

  it("closes the chunk being read outside a read-through", () => {
    const viewStore = createViewStore({ focusMode: false });
    renderViewportCode(viewStore, createPositionOn("chunk-a"));

    setPhoneScreen(true);

    expect(viewStore.getState().openChunks.size).toBe(0);
  });
});
