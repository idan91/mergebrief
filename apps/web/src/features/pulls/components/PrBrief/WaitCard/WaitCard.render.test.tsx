// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { WaitReasons, type WaitReason } from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrStates } from "types";

import { I18nProvider } from "../../../../../i18n/I18nProvider";
import type { Span } from "../../../utils/briefRouteState";
import { WaitCard } from ".";

vi.mock("@web/utils/diffTokens/client", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    canTokenizeChunks: () => false,
    warmDiffTokenWorker: () => undefined,
  };
});

const SPAN: Span = { base: "base1234", head: "head1234" };
const REPO_ID = "acme/widgets";
const PR_NUMBER = 7;
const FILE = "src/widgets.ts";
const DIFF_TEXT = [
  `diff --git a/${FILE} b/${FILE}`,
  `--- a/${FILE}`,
  `+++ b/${FILE}`,
  "@@ -1,1 +1,2 @@",
  " const a = 1;",
  "+const b = 2;",
].join("\n");

function mountWaitCard(span: Span | undefined, waitReason?: WaitReason): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    ["pr-diff", REPO_ID, PR_NUMBER, SPAN.base, SPAN.head, "compare"],
    DIFF_TEXT,
  );
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <WaitCard
          phase={undefined}
          prNumber={PR_NUMBER}
          repoId={REPO_ID}
          rerun={{
            prState: PrStates.OPEN,
            appInstalled: true,
          }}
          span={span}
          status="pending"
          waitReason={waitReason}
        />
      </QueryClientProvider>
    </I18nProvider>,
  );
}

afterEach(cleanup);

describe("WaitCard", () => {
  it("shows the diff under the status with a span, and no line about it", () => {
    mountWaitCard(SPAN);

    const main = screen.getByRole("main");
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByTestId("wait-loader")).toBeTruthy();
    expect(main.textContent).toContain(FILE);
    expect(main.textContent).not.toContain("once the span is known");
  });

  it("says the diff is pending and shows no preview without a span", () => {
    mountWaitCard(undefined);

    const main = screen.getByRole("main");
    expect(screen.getByTestId("wait-loader")).toBeTruthy();
    expect(main.textContent).toContain("once the span is known");
    expect(main.textContent).not.toContain(FILE);
  });

  it("keeps the diff readable under a stalled head", () => {
    mountWaitCard(SPAN, WaitReasons.STALLED);

    const main = screen.getByRole("main");
    expect(screen.queryByTestId("wait-loader")).toBeNull();
    expect(main.textContent).toContain("No brief is on the way");
    expect(main.textContent).toContain(FILE);
  });
});
