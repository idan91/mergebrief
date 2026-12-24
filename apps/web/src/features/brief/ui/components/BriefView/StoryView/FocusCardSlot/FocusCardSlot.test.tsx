// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import {
  createReviewFlowStore,
  ReviewFlowProvider,
} from "@web/features/review/session";
import {
  createReadingPositionStore,
  ReadingPositionProvider,
} from "../../reading/reading-position";
import { FocusCardSlot } from ".";

const CHUNK_IDS = ["a", "b", "c", "d", "e"];

function makeFlowStore() {
  return createReviewFlowStore(
    {
      saveComment: () => Promise.resolve(true),
      updateComment: () => Promise.resolve(true),
      deleteComment: () => undefined,
      toggleComment: () => undefined,
      reanchorComment: () => true,
    },
    appI18n.t,
  );
}

interface MountLogProps {
  chunkId: string;
  log: string[];
}

function MountLog({ chunkId, log }: MountLogProps) {
  useEffect(() => {
    log.push(`+${chunkId}`);
    return () => {
      log.push(`-${chunkId}`);
    };
  }, [chunkId, log]);
  return null;
}

function renderSlots(activeChunkId: string) {
  const log: string[] = [];
  const positionStore = createReadingPositionStore();
  const { actions } = positionStore.getState();
  actions.setActive(activeChunkId, "g1");
  render(
    <ReviewFlowProvider store={makeFlowStore()}>
      <ReadingPositionProvider store={positionStore}>
        {CHUNK_IDS.map((chunkId, index) => (
          <FocusCardSlot
            key={chunkId}
            chunkId={chunkId}
            previousChunkId={CHUNK_IDS[index - 1]}
            nextChunkId={CHUNK_IDS[index + 1]}
          >
            <MountLog chunkId={chunkId} log={log} />
          </FocusCardSlot>
        ))}
      </ReadingPositionProvider>
    </ReviewFlowProvider>,
  );
  return {
    log,
    goTo: (chunkId: string) => act(() => actions.setActive(chunkId, "g1")),
  };
}

describe("FocusCardSlot", () => {
  it("mounts the current card first and its neighbours after it", () => {
    const { log } = renderSlots("c");

    expect(log).toEqual(["+c", "+b", "+d"]);
  });

  it("never unmounts a card, so a step back mounts nothing", () => {
    const { log, goTo } = renderSlots("b");
    log.length = 0;
    goTo("c");
    goTo("d");
    goTo("c");
    goTo("b");

    expect(log).toEqual(["+d", "+e"]);
  });

  it("mounts only the target and its neighbours on a jump", () => {
    const { log, goTo } = renderSlots("a");
    log.length = 0;
    goTo("e");

    expect(log).toEqual(["+e", "+d"]);
  });
});
