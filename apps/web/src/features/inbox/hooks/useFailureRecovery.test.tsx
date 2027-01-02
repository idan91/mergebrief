// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { InboxStates, type InboxState } from "../types";
import { useFailureRecovery } from "./useFailureRecovery";

interface InboxFailureRecoveryProps {
  state: Pick<InboxState, "kind">;
}

/** A fresh object each call: the hook tells one answer from the next by identity. */
function makeAnswer(kind: InboxState["kind"]): InboxFailureRecoveryProps {
  return { state: { kind } };
}

function renderRecovery(first: InboxFailureRecoveryProps) {
  return renderHook(
    ({ state }: InboxFailureRecoveryProps) => useFailureRecovery(state),
    {
      initialProps: first,
    },
  );
}

describe("useFailureRecovery", () => {
  it.each([InboxStates.READY, InboxStates.FAILED])(
    "is no recovery for a first answer that is %s",
    (kind) => {
      const { result } = renderRecovery(makeAnswer(kind));

      expect(result.current).toBe(false);
    },
  );

  it("holds for the ready answer that takes a failure's place", () => {
    const ready = makeAnswer(InboxStates.READY);
    const { result, rerender } = renderRecovery(makeAnswer(InboxStates.FAILED));

    rerender(ready);
    expect(result.current).toBe(true);

    rerender(ready);
    expect(result.current).toBe(true);
  });

  it("lets go at the answer after the recovery", () => {
    const { result, rerender } = renderRecovery(makeAnswer(InboxStates.FAILED));
    rerender(makeAnswer(InboxStates.READY));

    rerender(makeAnswer(InboxStates.READY));

    expect(result.current).toBe(false);
  });

  it("is no recovery when a ready answer follows a ready one", () => {
    const { result, rerender } = renderRecovery(makeAnswer(InboxStates.READY));

    rerender(makeAnswer(InboxStates.READY));

    expect(result.current).toBe(false);
  });

  it("is no recovery while one failure follows another", () => {
    const { result, rerender } = renderRecovery(makeAnswer(InboxStates.FAILED));

    rerender(makeAnswer(InboxStates.FAILED));

    expect(result.current).toBe(false);
  });

  it("holds again for the recovery from a later failure", () => {
    const { result, rerender } = renderRecovery(makeAnswer(InboxStates.READY));
    rerender(makeAnswer(InboxStates.FAILED));
    expect(result.current).toBe(false);

    rerender(makeAnswer(InboxStates.READY));

    expect(result.current).toBe(true);
  });
});
