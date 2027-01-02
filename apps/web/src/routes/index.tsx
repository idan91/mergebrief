import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { EmptyBlock } from "@web/components/EmptyBlock";
import { Header } from "@web/components/Header";
import { SignInPage } from "@web/components/SignInPage";
import {
  ShortcutsModal,
  type ShortcutSection,
} from "@web/components/ShortcutsModal";
import { AccountMenu } from "@web/features/account";
import {
  buildViewerQueryOptions,
  ensureViewerOperator,
} from "../features/account/queries";
import { LocalBriefsSection } from "@web/features/brief";
import { ConnectionNotice } from "@web/features/settings";
import { NoticeSurfaces, VersionNotice } from "@web/features/version";
import { prefetchConnectionNotice } from "../features/settings/queries";
import { buildVersionQueryOptions } from "../features/version/queries";
import { buildLocalBriefsQueryOptions } from "../features/brief/queries";
import { briefErrorDetail } from "@web/features/brief/model";
import {
  Controls,
  MissingRows,
  FailedInbox,
  FailedReadLine,
  InboxList,
  InstallFirst,
  NoInstallationLine,
  Pager,
  PersonalLine,
  ReviewCounts,
  UrlBox,
  useControlsFacade,
  readFirstLiveRead,
  readServerRunId,
  recordLoadedRun,
  useDueLiveRead,
  useFailureRecovery,
  useInboxSearchState,
  useHomeShortcuts,
  useRecoveryAnnouncement,
} from "@web/features/inbox";
import {
  buildInboxQueryOptions,
  cancelInboxReadWhenSuperseded,
  loadInbox,
  readCachedInboxKind,
  resolveHomeInboxStaleMs,
} from "../features/inbox/queries";
import {
  countChangedFilters,
  parseInboxSearch,
  readInboxParams,
} from "../features/inbox/search";
import {
  InboxEmptinesses,
  InboxStates,
  type InboxPage,
  type InboxSearch,
  type LiveReadState,
} from "../features/inbox/types";
import {
  readFailedReadCode,
  readInboxEmptiness,
  readLiveReadState,
} from "../features/inbox/utils";
import type { ApiErrorCode } from "../data/apiFetch";
import { listBriefFilesAhead } from "../data/brief-files-ahead";
import { listRouteFiles } from "../data/route-files";
import { appI18n } from "../i18n/I18nProvider";
import { useAskAgain } from "@web/hooks/useAskAgain";
import { useIdleFileDownloads } from "@web/hooks/useIdleFileDownloads";
import { useReloadOnChange } from "@web/hooks/useReloadOnChange";
import { isDemoBuild } from "@web/utils/demo-build";
import { buildPageTitle } from "@web/utils/pageTitle";
import { InboxLiveReads } from "types";
import styles from "./index.module.scss";
import sharedStyles from "./routeShared.module.scss";

export const Route = createFileRoute("/")({
  // The list's state is the URL: unknown values drop, defaults are omitted.
  validateSearch: (search: Record<string, unknown>): InboxSearch =>
    parseInboxSearch(search),
  loaderDeps: ({ search }) => ({
    inbox: readInboxParams(search),
    signInFailure: search.error,
  }),
  // The Inbox and the viewer prefetch in parallel through the in-process
  // apiFetch interface, the same authz gate the browser meets.
  loader: async ({ context, deps, abortController }) => {
    const firstLiveRead = readFirstLiveRead();
    // The server render fails fast; the client's own refetch keeps the retries.
    const inboxPrefetch = loadInbox(
      context.queryClient,
      deps.inbox,
      firstLiveRead,
    );
    cancelInboxReadWhenSuperseded(
      context.queryClient,
      deps.inbox,
      inboxPrefetch,
      abortController.signal,
    );
    const prefetches: Promise<unknown>[] = [
      inboxPrefetch,
      context.queryClient
        .ensureQueryData({ ...buildViewerQueryOptions(), retry: false })
        .catch(() => undefined),
      // The version notice sits above the content: prefetched so the band
      // renders with the page instead of shifting it after scroll restore.
      context.queryClient.prefetchQuery({
        ...buildVersionQueryOptions(),
        retry: false,
      }),
      // An Operator's failing-key band sits above it, prefetched for the
      // same reason; no other viewer starts the read.
      ensureViewerOperator(context.queryClient).then((operator) =>
        prefetchConnectionNotice(context.queryClient, operator),
      ),
    ];
    // The DEV file surface, prefetched only behind a session (the readers
    // refuse without one) and never allowed to fail the page. The `if` is a
    // build-time constant, so production keeps the two above.
    if (!import.meta.env.PROD) {
      prefetches.push(
        context.queryClient
          .ensureQueryData(buildInboxQueryOptions(deps.inbox, firstLiveRead))
          .then((inbox) =>
            inbox.kind === InboxStates.READY
              ? context.queryClient.ensureQueryData(
                  buildLocalBriefsQueryOptions(),
                )
              : undefined,
          )
          .catch(() => undefined),
      );
    }
    await Promise.all(prefetches);

    // The reason renders only signed out; anywhere else it drops from the address.
    const inbox = await inboxPrefetch;
    const signedOut = inbox.kind === InboxStates.SIGNED_OUT;
    const failureOutlivedSignIn =
      deps.signInFailure !== undefined && !signedOut;
    if (failureOutlivedSignIn) {
      throw redirect({
        to: "/",
        search: (previous) =>
          parseInboxSearch({ ...previous, error: undefined }),
        replace: true,
      });
    }

    const rowsShown =
      inbox.kind === InboxStates.READY && inbox.page.items.length > 0;
    const briefFiles = rowsShown
      ? await listRouteFiles("/repos/$repoId/pulls/$prNumber")
      : [];
    return { signedOut, briefFiles, serverRunId: readServerRunId() };
  },
  head: ({ loaderData, match }) => {
    // Home renders the cached inbox, which a read since the last load may have moved.
    const inboxKind = readCachedInboxKind(
      match.context.queryClient,
      match.loaderDeps.inbox,
    );
    let signedOut = loaderData?.signedOut ?? false;
    if (inboxKind !== undefined) {
      signedOut = inboxKind === InboxStates.SIGNED_OUT;
    }
    const pageName = signedOut
      ? appI18n.t("shell.pageTitle.signIn")
      : appI18n.t("shell.pageTitle.home");

    return { meta: [{ title: buildPageTitle(appI18n.t, [pageName]) }] };
  },
  component: Home,
  errorComponent: HomeError,
});

function Home() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  const { briefFiles, serverRunId } = Route.useLoaderData();
  useIdleFileDownloads(listBriefFilesAhead(briefFiles));
  const queryClient = useQueryClient();
  const params = readInboxParams(search);
  const inbox = useSuspenseQuery({
    ...buildInboxQueryOptions(params, InboxLiveReads.BACKGROUND),
    staleTime: (query) => resolveHomeInboxStaleMs(query.state.data),
  });
  useDueLiveRead(inbox);
  useEffect(() => {
    if (serverRunId !== undefined) {
      recordLoadedRun(serverRunId);
    }
  }, [serverRunId]);
  const state = inbox.data;
  const recovered = useFailureRecovery(state);
  const recoveryAnnouncement = useRecoveryAnnouncement(state.kind);
  const failed = state.kind === InboxStates.FAILED;
  const gaveUpEarly = failed && state.gaveUpEarly;
  useAskAgain(gaveUpEarly, async (init) => {
    const options = buildInboxQueryOptions(
      params,
      InboxLiveReads.BACKGROUND,
      init,
    );
    const answer = await queryClient
      .fetchQuery({ ...options, staleTime: 0 })
      .catch(() => undefined);
    return answer === undefined || answer.kind === InboxStates.FAILED;
  });
  const listShown = state.kind === InboxStates.READY;
  const signedOut = state.kind === InboxStates.SIGNED_OUT;
  const shortcuts = useHomeShortcuts(listShown);
  useReloadOnChange(signedOut);
  // The hosted demo has no generator behind it, so the box would only refuse.
  const canGenerate = !isDemoBuild();
  const [urlBoxUsed, setUrlBoxUsed] = useState(false);
  // A box the reader has used stays mounted when the list arrives, with its
  // text, focus and submit; the list then offers no second one.
  const urlBoxShown = canGenerate && (failed || urlBoxUsed);

  async function retryRead(): Promise<boolean> {
    const result = await inbox.refetch();
    return result.isSuccess && result.data.kind === InboxStates.READY;
  }

  if (signedOut) {
    return (
      <SignInPage
        failure={search.error}
        heading={t("shell.signIn.heading")}
        lead={t("shell.signIn.lead")}
      />
    );
  }

  const urlBox = urlBoxShown ? (
    <div
      className={styles["urlBox"]}
      onChange={() => setUrlBoxUsed(true)}
      onFocus={() => setUrlBoxUsed(true)}
    >
      <UrlBox />
    </div>
  ) : null;

  let signedInHome: ReactNode = null;
  if (!failed) {
    const { page } = state;
    // The failure line pushes the rows down, so the first failure over rows
    // that were just shown leaves it to the list's own mark.
    const markedInList =
      page.liveReadDue === true && inbox.errorUpdateCount === 1;
    const failedRead = markedInList
      ? undefined
      : readFailedReadCode(inbox.error);
    // Offline, the read waits for the connection instead of failing.
    const readStopped = inbox.isError || inbox.isPaused;
    const liveRead = readLiveReadState(page, readStopped);
    signedInHome = (
      <SignedInHome
        canGenerate={canGenerate && !urlBoxShown}
        failedRead={failedRead}
        liveRead={liveRead}
        page={page}
        readAt={inbox.dataUpdatedAt}
        recovered={recovered}
        search={search}
        onRetry={retryRead}
      />
    );
  }

  // One shell for every signed-in state, so the main landmark survives a
  // state change and focus handed to it after a retry lands on a node that stays.
  return (
    <HomeShell shortcuts={listShown ? shortcuts : undefined}>
      {failed || urlBoxShown ? (
        <div className={styles["lead"]}>
          {failed ? (
            <FailedInbox code={state.code} onRetry={retryRead} />
          ) : null}
          {urlBox}
        </div>
      ) : null}
      {signedInHome}
      <p
        aria-atomic="true"
        aria-live="polite"
        className="sr-only"
        role="status"
      >
        {recoveryAnnouncement}
      </p>
    </HomeShell>
  );
}

const HOME_SHORTCUTS: ShortcutSection[] = [
  {
    id: "list",
    headingKey: "home.shortcuts.sectionList",
    shortcuts: [
      { keys: ["\u2193"], descriptionKey: "home.shortcuts.cursorDownInList" },
      { keys: ["J"], descriptionKey: "home.shortcuts.cursorDown" },
      { keys: ["\u2191"], descriptionKey: "home.shortcuts.cursorUpInList" },
      { keys: ["K"], descriptionKey: "home.shortcuts.cursorUp" },
      { keys: ["Enter"], descriptionKey: "home.shortcuts.openRow" },
      { keys: ["X"], descriptionKey: "home.shortcuts.toggleSelect" },
      { keys: ["/"], descriptionKey: "home.shortcuts.focusSearch" },
      { keys: ["U"], descriptionKey: "home.shortcuts.focusUrl" },
      { keys: ["?"], descriptionKey: "home.shortcuts.toggleShortcuts" },
      { keys: ["Esc"], descriptionKey: "home.shortcuts.closeMenu" },
    ],
  },
];

export interface HomeShellProps {
  children: ReactNode;
  /** Present only where the list is, so the bindings it names exist. */
  shortcuts?: ReturnType<typeof useHomeShortcuts> | undefined;
}

/** The one-tier Header over the full-bleed Home column, whatever the signed-in state. */
function HomeShell({ children, shortcuts }: HomeShellProps) {
  return (
    <div className={styles["page"]}>
      <Header end={<AccountMenu onOpenShortcuts={shortcuts?.open} />} />
      <ConnectionNotice surface={NoticeSurfaces.HOME} />
      <VersionNotice surface={NoticeSurfaces.HOME} />
      <main className={styles["home"]} id="main-content" tabIndex={-1}>
        {children}
      </main>
      {shortcuts === undefined ? null : (
        <ShortcutsModal
          close={shortcuts.close}
          open={shortcuts.isOpen}
          sections={HOME_SHORTCUTS}
        />
      )}
    </div>
  );
}

export interface SignedInHomeProps {
  page: InboxPage;
  /** Epoch ms the page was read. */
  readAt: number;
  /** The page took a failed read's place. */
  recovered: boolean;
  search: InboxSearch;
  /** False in the hosted demo, which cannot generate, and while Home shows its own paste box. */
  canGenerate: boolean;
  /** Why the last read of the page on screen failed; absent while it is current. */
  failedRead: ApiErrorCode | undefined;
  liveRead: LiveReadState;
  /** Read the list again; true once it arrived. */
  onRetry: () => Promise<boolean>;
}

function SignedInHome({
  canGenerate,
  failedRead,
  liveRead,
  page,
  readAt,
  recovered,
  search,
  onRetry,
}: SignedInHomeProps) {
  const { t } = useTranslation();
  const searchFieldRef = useRef<HTMLInputElement>(null);
  const state = useInboxSearchState(search, page.total, page.pageSize);
  const controls = useControlsFacade(page, search, state.choices, state.write);
  const changedCount = countChangedFilters(search);
  const emptiness = readInboxEmptiness(
    page,
    changedCount,
    state.choices.archived,
    state.choices.generation,
  );
  const noInstallation = page.reachableInstallations.length === 0;
  const installUrl = page.installUrl;
  const empty = emptiness === InboxEmptinesses.EMPTY;
  const firstRun = noInstallation && installUrl !== undefined && empty;
  const pageKey = JSON.stringify(search);

  function writeSearchText(text: string): void {
    // A text the URL already holds is no change, so the page stays put.
    state.write((live) => (live.searchText === text ? {} : { q: text }));
  }
  const rowsMissing = emptiness !== InboxEmptinesses.ROWS && !empty;
  const list = rowsMissing ? (
    <MissingRows
      choices={state.choices}
      emptiness={emptiness}
      page={page}
      search={search}
      onClear={() => {
        state.clear();
        searchFieldRef.current?.focus();
      }}
      onSearchMissAction={() => searchFieldRef.current?.focus()}
      onWrite={state.write}
    />
  ) : null;

  return (
    <>
      <div className={styles["lead"]}>
        <div className={styles["overview"]}>
          <PersonalLine counts={page.counts} empty={empty} />
          {empty ? null : (
            <div className={styles["counts"]}>
              <ReviewCounts
                counts={page.counts}
                reviews={state.choices.reviews}
                onChoose={state.chooseReview}
              />
            </div>
          )}
          {firstRun ? (
            <InstallFirst canGenerate={canGenerate} installUrl={installUrl} />
          ) : (
            <>
              {canGenerate && empty ? <UrlBox /> : null}
              {noInstallation ? (
                <NoInstallationLine installUrl={installUrl} />
              ) : null}
            </>
          )}
        </div>
        <FailedReadLine code={failedRead} onRetry={onRetry} />
      </div>
      {empty ? (
        <EmptyBlock
          ghostMark
          panel
          detail={t("home.empty.detail")}
          heading={<h2>{t("home.empty.listHeading")}</h2>}
        />
      ) : (
        <div className={styles["inbox"]}>
          <InboxList
            controls={
              <Controls
                canGenerate={canGenerate}
                changedCount={changedCount}
                heldView={controls.heldView}
                filters={controls.filters}
                sort={controls.sort}
                direction={controls.direction}
                layout={controls.layout}
                searchTextOverride={state.searchTextOverride}
                searchText={state.choices.searchText}
                total={page.total}
                onClear={state.clearFacets}
                onDropPendingSearch={state.dropPendingSearchText}
                searchFieldRef={searchFieldRef}
                onSearch={writeSearchText}
              />
            }
            items={page.items}
            sort={state.choices.sort}
            layout={state.choices.layout}
            archived={state.choices.archived}
            pageKey={pageKey}
            liveReadDue={page.liveReadDue ?? false}
            liveRead={liveRead}
            readAt={readAt}
            recovered={recovered}
            params={readInboxParams(search)}
            total={page.total}
            pageSize={page.pageSize}
          >
            {list}
          </InboxList>
          <Pager
            page={state.choices.page}
            pageSize={page.pageSize}
            total={page.total}
            onPage={(next) =>
              state.write((live) => ({
                page: typeof next === "number" ? next : next(live.page),
              }))
            }
          />
        </div>
      )}
      {import.meta.env.PROD ? null : <LocalBriefsSection enabled />}
    </>
  );
}

export interface HomeErrorProps {
  error: unknown;
}

function HomeError({ error }: HomeErrorProps) {
  const { t } = useTranslation();
  return (
    <main className="main" id="main-content" tabIndex={-1}>
      <section className={sharedStyles["errorState"]}>
        <h1>{t("shell.briefListFailed")}</h1>
        {/* Curated copy only: a raw server message would leak internals. */}
        <p>{briefErrorDetail(t, error)}</p>
      </section>
    </main>
  );
}
