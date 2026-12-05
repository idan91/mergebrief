import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PrStates } from "types";

import { I18nProvider } from "../../../../../i18n/I18nProvider";
import { WaitCard, type WaitCardProps } from ".";

/** The span a wait page starts on. */
export const WAIT_SPAN = { base: "base1234", head: "head1234" };
const REPO_ID = "42";
const PR_NUMBER = 7;

type WaitSpan = typeof WAIT_SPAN;

/** What a test may set on the page; the rest is a running first brief with a known span. */
export type WaitPageOverrides = Pick<
  WaitCardProps,
  "diffSearch" | "clearDiffParam"
>;

export function makeWaitClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

/** Lands a span's diff in `client`, as its read would. */
export function landDiff(
  client: QueryClient,
  span: WaitSpan,
  diff: string,
): void {
  client.setQueryData(
    ["pr-diff", REPO_ID, PR_NUMBER, span.base, span.head, "compare"],
    diff,
  );
}

/** The wait page of a running brief over `span`, reading its diff from `client`. */
export function makeWaitPageOn(
  client: QueryClient,
  span: WaitSpan | undefined,
  overrides: WaitPageOverrides = {},
): ReactNode {
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <WaitCard
          clearDiffParam={overrides.clearDiffParam}
          diffSearch={overrides.diffSearch}
          phase="generating"
          prNumber={PR_NUMBER}
          repoId={REPO_ID}
          rerun={{ prState: PrStates.OPEN, appInstalled: true }}
          span={span}
          status="running"
        />
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** The wait page of a running brief over `diff`; `null` leaves the diff unread, so the page waits on it. */
export function makeWaitPage(
  diff: string | null,
  overrides: WaitPageOverrides = {},
): ReactNode {
  const client = makeWaitClient();
  if (diff !== null) {
    landDiff(client, WAIT_SPAN, diff);
  }

  return makeWaitPageOn(client, WAIT_SPAN, overrides);
}
