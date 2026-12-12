// @vitest-environment jsdom
import { focusManager, QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { NoticeSurfaces } from "@web/features/version";
import { renderInRouter } from "@web/test/router";
import { buildConnectionsQueryOptions } from "../../queries";
import { makeConnectionEntry } from "../../test-utils/fixtures";
import type { ConnectionEntry } from "../../types";
import { CONNECTIONS_PATH } from "../InstancePanel/value-save/test-utils";
import { ConnectionNotice } from ".";

const fetchMock = vi.fn<typeof fetch>();

function makeViewer(operator: boolean): ViewerState {
  return {
    kind: ViewerStates.SIGNED_IN,
    login: "op",
    avatarUrl: "https://avatars.example/op.png",
    operator,
  };
}

function answerConnections(rows: readonly ConnectionEntry[]): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json({ connections: rows })),
  );
}

function countConnectionReads(): number {
  const urls = fetchMock.mock.calls.map(([input]) =>
    input instanceof Request ? input.url : input.toString(),
  );
  return urls.filter((url) => url.includes(CONNECTIONS_PATH)).length;
}

async function mountNotice(
  viewer: ViewerState,
  cached?: readonly ConnectionEntry[],
): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  if (cached !== undefined) {
    queryClient.setQueryData(buildConnectionsQueryOptions().queryKey, {
      connections: cached,
    });
  }
  await renderInRouter(
    <ConnectionNotice surface={NoticeSurfaces.HOME} />,
    queryClient,
    ["/settings"],
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  focusManager.setFocused(undefined);
});

describe("ConnectionNotice", () => {
  it("tells an Operator which key is failing and links to Connections", async () => {
    answerConnections([
      makeConnectionEntry("anthropic", "failing"),
      makeConnectionEntry("openai", "active"),
    ]);
    await mountNotice(makeViewer(true));

    const band = await screen.findByRole("status", {
      name: "Failing key notice",
    });
    expect(band.textContent).toContain(
      "The Anthropic key is failing. Anthropic refused it at the last check.",
    );
    const link = screen.getByRole("link", { name: "Open Connections" });
    expect(link.getAttribute("href")).toBe(
      "/settings?tab=instance&section=connections",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("counts several failing keys without naming them", async () => {
    answerConnections([
      makeConnectionEntry("anthropic", "failing"),
      makeConnectionEntry("openrouter", "failing"),
      makeConnectionEntry("openai", "failing"),
    ]);
    await mountNotice(makeViewer(true));

    const band = await screen.findByRole("status", {
      name: "Failing key notice",
    });
    expect(band.textContent).toContain(
      "3 provider keys are failing. Their providers refused them at the last check.",
    );
  });

  it("shows nothing while no key in use is failing", async () => {
    answerConnections([
      makeConnectionEntry("anthropic", "rejected"),
      makeConnectionEntry("openai", "pending"),
    ]);
    await mountNotice(makeViewer(true));

    await waitFor(() => {
      expect(countConnectionReads()).toBe(1);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reads nothing for a viewer who is not an Operator", async () => {
    answerConnections([makeConnectionEntry("anthropic", "failing")]);
    await mountNotice(makeViewer(false));

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("hides a cached failing key from a viewer who is not an Operator", async () => {
    await mountNotice(makeViewer(false), [
      makeConnectionEntry("anthropic", "failing"),
    ]);

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reads nothing for a viewer who is signed out", async () => {
    answerConnections([makeConnectionEntry("anthropic", "failing")]);
    await mountNotice({ kind: ViewerStates.SIGNED_OUT });

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads again on focus only once its read is a minute old", async () => {
    answerConnections([makeConnectionEntry("anthropic", "failing")]);
    await mountNotice(makeViewer(true));
    await screen.findByRole("status", { name: "Failing key notice" });

    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await Promise.resolve();
    });

    expect(countConnectionReads()).toBe(1);
  });
});
