// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerWith, readRequestUrl } from "@web/test/requests";
import { makeItem } from "@web/features/inbox/test-utils";
import { useInboxPurge } from "./useInboxPurge";

const INDETERMINATE_COPY =
  "We could not confirm the attachment branch was deleted. Check the repository on GitHub.";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
});

function renderInboxPurge() {
  const announce = vi.fn();
  const { result } = renderHook(() => useInboxPurge({ announce }));
  return { result, announce };
}

describe("useInboxPurge", () => {
  it("confirming deletes the repository's branch once and announces it", async () => {
    answerWith(fetchMock, 200, { ok: true });
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(readRequestUrl(url)).toMatch(/\/api\/repos\/424242\/attachments$/);
    expect(init?.method).toBe("DELETE");
    expect(announce).toHaveBeenCalledWith("Attachment branch deleted");
    expect(result.current.pending).toBeUndefined();
    expect(result.current.busy).toBe(false);
  });

  it("an admin-only refusal announces the admin copy", async () => {
    answerWith(fetchMock, 403, { error: "x", code: "attachments-admin-only" });
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(announce).toHaveBeenCalledWith(
      "Only a repository admin can delete this repository's attachment branch",
    );
    expect(result.current.pending).toBeUndefined();
  });

  it("a refused delete names the branch to delete on GitHub", async () => {
    answerWith(fetchMock, 403, { error: "x", code: "attachments-disabled" });
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(announce).toHaveBeenCalledWith(
      "This repository does not let the App delete the branch; delete mergebrief/attachments on GitHub",
    );
  });

  it("a permission the App lacks names the branch to delete on GitHub", async () => {
    answerWith(fetchMock, 403, { error: "x", code: "github-permission" });
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(announce).toHaveBeenCalledWith(
      "The MergeBrief App may not write to this repository, so the branch stays; delete mergebrief/attachments on GitHub",
    );
  });

  it("a dropped connection says the delete is unconfirmed", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(announce).toHaveBeenCalledWith(INDETERMINATE_COPY);
    expect(result.current.pending).toBeUndefined();
    expect(result.current.busy).toBe(false);
  });

  it("a bad gateway keeps the failed copy", async () => {
    answerWith(fetchMock, 502, { error: "x", code: "github-unavailable" });
    const { result, announce } = renderInboxPurge();
    act(() => result.current.requestPurge(makeItem()));

    await act(async () => {
      await result.current.confirm();
    });

    expect(announce).toHaveBeenCalledWith(
      "Delete failed; the attachment branch is still there",
    );
  });
});
