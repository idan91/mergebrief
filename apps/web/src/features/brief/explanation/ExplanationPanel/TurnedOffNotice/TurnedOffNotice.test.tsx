// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { renderInRouter } from "@web/test/router";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { TurnedOffNotice } from ".";

const LEAD = "High-level explanations aren’t turned on.";
const SETTINGS_LINK = "Turn them on in Settings";

async function mountNotice(operator: boolean): Promise<void> {
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    login: "reader",
    avatarUrl: "https://avatars.example/reader.png",
    operator,
  };
  const client = new QueryClient();
  client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  await renderInRouter(
    <main id={MAIN_CONTENT_ID} tabIndex={-1}>
      <TurnedOffNotice />
    </main>,
    client,
    ["/settings"],
  );
}

afterEach(() => {
  window.sessionStorage.clear();
});

it("tells a reviewer who can turn explanations on", async () => {
  await mountNotice(false);
  expect(await screen.findByText(LEAD)).toBeTruthy();
  expect(screen.getByText(/An operator can turn them on\./)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

it("takes an operator to the setting that turns them on", async () => {
  await mountNotice(true);
  const link = await screen.findByRole("link", { name: SETTINGS_LINK });
  const address = new URL(
    link.getAttribute("href") ?? "",
    "https://mergebrief.example",
  );
  expect(address.pathname).toBe("/settings");
  expect(address.searchParams.get("tab")).toBe("instance");
  expect(address.searchParams.get("section")).toBe("generation");
  expect(screen.queryByText(/An operator can/)).toBeNull();
});

it("stays away once dismissed and hands focus to the page", async () => {
  await mountNotice(false);
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText(LEAD)).toBeNull();
  expect(document.activeElement?.id).toBe(MAIN_CONTENT_ID);
});
