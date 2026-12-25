// The Inbox's queryOptions door: one numbered page over the isomorphic
// `apiFetch` boundary, so the Home loader prefetches it through the same
// authz gate the browser meets. A 401 is the signed-out Home and any other
// refusal is the failed list, both answers rather than throws, so the page
// keeps its header and URL box. A refusal over a ready page throws instead,
// so the reader keeps the list they are working in. A ready list polls while
// the tab is visible; any other answer stops the poll and a window focus
// re-reads it, at once after a failure.
import {
  queryOptions,
  type Query,
  type QueryClient,
  type QueryFunctionContext,
  type QueryKey,
  type QueryState,
} from "@tanstack/react-query";
import {
  InboxQueryKeys,
  ProductActionIds,
  ProductOperations,
  ProductQueryIds,
} from "contract";

import {
  ApiError,
  ApiErrorCodes,
  apiFetch,
  apiJsonFromResponse,
  readWireCode,
  SIGNED_OUT_READ,
} from "../../data/apiFetch";
import { readFailureKind, request } from "../../data/request";
import type { WriteKindTable } from "../../data/request/types";
import { LIVE_POLL_MS } from "@web/features/pulls/consts";
import { InboxArchivedFilters, type InboxArchivedFilter } from "types/inbox";
import { INBOX_QUERY_ROOT } from "./consts";
import { parseInboxResponse } from "./schemas";
import {
  InboxStates,
  RowWriteResultKinds,
  type ArchivePullResult,
  type DeletePullResult,
  type InboxItem,
  type InboxPage,
  type InboxQueryParams,
  type InboxState,
  type PurgeAttachmentsResult,
  type RowWriteFailureKind,
} from "./types";
import { buildInboxSearch, dropPageRows, restorePageRows } from "./utils";

const INBOX_PATH = ProductOperations[ProductQueryIds.LIST_INBOX].path;
const INBOX_STALE_MS = 15_000;

function resolveInboxPollMs(
  read: Pick<QueryState<InboxState>, "data" | "status">,
): number | false {
  const ready =
    read.status === "success" && read.data?.kind === InboxStates.READY;
  if (!ready) {
    return false;
  }
  return LIVE_POLL_MS;
}

export function buildInboxQueryOptions(params: InboxQueryParams) {
  const search = buildInboxSearch(params);
  const path = `${INBOX_PATH}${search}`;
  return queryOptions({
    queryKey: [INBOX_QUERY_ROOT, search],
    staleTime: (query) =>
      query.state.data?.kind === InboxStates.FAILED ? 0 : INBOX_STALE_MS,
    refetchInterval: (query) => resolveInboxPollMs(query.state),
    queryFn: async ({
      client,
      queryKey,
      signal,
    }: QueryFunctionContext): Promise<InboxState> => {
      const response = await apiFetch(path, { ...SIGNED_OUT_READ, signal });
      if (response.status === 401) {
        return { kind: InboxStates.SIGNED_OUT };
      }
      if (!response.ok) {
        // Only a code the API wrote names a side; a codeless answer is a
        // proxy speaking for a down server, never GitHub.
        const body: unknown = await response.json().catch(() => undefined);
        const code = readWireCode(body) ?? ApiErrorCodes.INTERNAL_ERROR;
        const shown = client.getQueryData<InboxState>(queryKey);
        if (shown?.kind === InboxStates.READY) {
          throw new ApiError(code, response.status, path);
        }
        return { kind: InboxStates.FAILED, code };
      }

      const parsed = parseInboxResponse(
        await apiJsonFromResponse(response, path),
      );
      if (!parsed.ok) {
        throw new ApiError(ApiErrorCodes.MALFORMED, response.status, path);
      }
      return { kind: InboxStates.READY, page: parsed.value };
    },
  });
}

/**
 * Stops the read of these params if `superseded` aborts before it settles:
 * a newer navigation, such as the next pause in typing a search, asked for
 * another list and nobody waits for this one.
 */
export function cancelInboxReadWhenSuperseded(
  queryClient: QueryClient,
  params: InboxQueryParams,
  read: Promise<unknown>,
  superseded: AbortSignal,
): void {
  const queryKey = buildInboxQueryOptions(params).queryKey;
  function cancelRead(): void {
    void queryClient.cancelQueries({ queryKey, exact: true });
  }
  function stopWatching(): void {
    superseded.removeEventListener("abort", cancelRead);
  }

  superseded.addEventListener("abort", cancelRead, { once: true });
  void read.then(stopWatching, stopWatching);
}

/** The inbox's state for these params as cached now, without a read; absent before the first. */
export function readCachedInboxKind(
  queryClient: QueryClient,
  params: InboxQueryParams,
): InboxState["kind"] | undefined {
  return queryClient.getQueryData(buildInboxQueryOptions(params).queryKey)
    ?.kind;
}

type ArchiveFailureKind = Exclude<
  ArchivePullResult["kind"],
  typeof RowWriteResultKinds.ARCHIVED | typeof RowWriteResultKinds.UNARCHIVED
>;
type PurgeFailureKind = Exclude<
  PurgeAttachmentsResult["kind"],
  typeof RowWriteResultKinds.PURGED
>;

const DeleteKinds: WriteKindTable<RowWriteFailureKind> = {
  [ApiErrorCodes.FORBIDDEN]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.GITHUB_PERMISSION]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.SCOPE_EXCEEDED]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.HUMAN_ONLY]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.NO_REPO_WRITE_ACCESS]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.REPO_ADMIN_ONLY]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.ATTACHMENTS_DISABLED]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.ATTACHMENTS_ADMIN_ONLY]: RowWriteResultKinds.FORBIDDEN,
  [ApiErrorCodes.NOT_FOUND]: RowWriteResultKinds.NOT_FOUND,
  fallback: RowWriteResultKinds.FAILED,
};

const PurgeKinds: WriteKindTable<PurgeFailureKind> = {
  ...DeleteKinds,
  [ApiErrorCodes.ATTACHMENTS_DISABLED]: RowWriteResultKinds.DISABLED,
  [ApiErrorCodes.GITHUB_PERMISSION]: RowWriteResultKinds.APP_PERMISSION,
};

// An archive only ever touches the viewer's own Inbox, so a refusal reads as
// a plain failure.
const ArchiveKinds: WriteKindTable<ArchiveFailureKind> = {
  [ApiErrorCodes.NOT_FOUND]: RowWriteResultKinds.NOT_FOUND,
  fallback: RowWriteResultKinds.FAILED,
};

/** The owner-only purge of one pasted row: no GitHub call, so an unreadable repository still lets it go. */
export async function deleteOwnPull(
  repoId: string,
  prNumber: number,
): Promise<DeletePullResult> {
  try {
    await request(ProductActionIds.DELETE_OWN_PULL, {
      params: { repoId, prNumber },
    });
    return { kind: RowWriteResultKinds.DELETED };
  } catch (error) {
    return { kind: readFailureKind(error, DeleteKinds) };
  }
}

/** The gated delete of a repository's whole attachments branch. */
export async function purgeAttachments(
  repoId: string,
): Promise<PurgeAttachmentsResult> {
  try {
    await request(ProductActionIds.PURGE_ATTACHMENTS, {
      params: { repoId },
      unauthorizedLeavesForSignIn: true,
    });
    return { kind: RowWriteResultKinds.PURGED };
  } catch (error) {
    return { kind: readFailureKind(error, PurgeKinds) };
  }
}

/** The gated delete of one pull request's briefs. */
export async function deletePull(
  repoId: string,
  prNumber: number,
): Promise<DeletePullResult> {
  try {
    await request(ProductActionIds.DELETE_PULL, {
      params: { repoId, prNumber },
      unauthorizedLeavesForSignIn: true,
    });
    return { kind: RowWriteResultKinds.DELETED };
  } catch (error) {
    return { kind: readFailureKind(error, DeleteKinds) };
  }
}

/** Put the row out of the viewer's Inbox until a new brief lands. */
export async function archivePull(
  repoId: string,
  prNumber: number,
): Promise<ArchivePullResult> {
  try {
    await request(ProductActionIds.ARCHIVE_PULL, {
      params: { repoId, prNumber },
      unauthorizedLeavesForSignIn: true,
    });
    return { kind: RowWriteResultKinds.ARCHIVED };
  } catch (error) {
    return { kind: readFailureKind(error, ArchiveKinds) };
  }
}

/** Bring an archived row back to the viewer's Inbox. */
export async function unarchivePull(
  repoId: string,
  prNumber: number,
): Promise<ArchivePullResult> {
  try {
    await request(ProductActionIds.UNARCHIVE_PULL, {
      params: { repoId, prNumber },
      unauthorizedLeavesForSignIn: true,
    });
    return { kind: RowWriteResultKinds.UNARCHIVED };
  } catch (error) {
    return { kind: readFailureKind(error, ArchiveKinds) };
  }
}

/**
 * Stores a page the browser worked out, still due the server's own answer. A
 * write into the cache counts as a good read, so a failed one is put back: the
 * page keeps saying the list could not be updated.
 */
function writeInboxPage(
  queryClient: QueryClient,
  queryKey: QueryKey,
  change: (page: InboxPage) => InboxPage | undefined,
): void {
  const list = queryClient
    .getQueryCache()
    .find<InboxState>({ queryKey, exact: true });
  if (list?.state.data?.kind !== InboxStates.READY) {
    return;
  }
  const { error, status, data } = list.state;
  const page = change(data.page);
  if (page === undefined) {
    return;
  }
  const next: InboxState = { kind: InboxStates.READY, page };
  queryClient.setQueryData(queryKey, next);
  list.setState({ error, status, isInvalidated: true });
}

function isListOfView(query: Query, archived: InboxArchivedFilter): boolean {
  const search = new URLSearchParams(String(query.queryKey[1]));
  const view = search.get(InboxQueryKeys.ARCHIVED) ?? InboxArchivedFilters.HIDE;
  return view === archived;
}

/** Takes the rows that left a view out of every cached list of it, ahead of the re-read. */
export function dropInboxRows(
  queryClient: QueryClient,
  gone: readonly InboxItem[],
  archived: InboxArchivedFilter,
): void {
  const lists = queryClient.getQueryCache().findAll({
    queryKey: [INBOX_QUERY_ROOT],
    predicate: (query) => isListOfView(query, archived),
  });
  for (const list of lists) {
    writeInboxPage(queryClient, list.queryKey, (page) =>
      dropPageRows(page, gone, archived),
    );
  }
}

/**
 * Keeps the gone rows out of a list whose read was already on its way when
 * they went and which no component shows yet, such as a page being opened.
 * The re-read after a write replaces a shown list's read, never that one.
 */
export function dropInboxRowsFromLateReads(
  queryClient: QueryClient,
  gone: readonly InboxItem[],
  archived: InboxArchivedFilter,
): void {
  const lateReads = queryClient.getQueryCache().findAll({
    queryKey: [INBOX_QUERY_ROOT],
    type: "inactive",
    fetchStatus: "fetching",
    predicate: (query) => isListOfView(query, archived),
  });
  for (const { queryKey, promise } of lateReads) {
    const dropAndReadAgain = (): void => {
      writeInboxPage(queryClient, queryKey, (page) =>
        dropPageRows(page, gone, archived),
      );
      void queryClient.invalidateQueries({ queryKey, exact: true });
    };
    void promise?.then(dropAndReadAgain, () => undefined);
  }
}

/** The list rows were archived from, as it stood then: where an Undo puts them back. */
export interface InboxListSnapshot {
  readonly params: InboxQueryParams;
  readonly items: readonly InboxItem[];
}

/** Puts the rows an Undo brought back into the list they left, ahead of the re-read. */
export function restoreInboxRows(
  queryClient: QueryClient,
  restored: readonly InboxItem[],
  before: InboxListSnapshot,
): void {
  const { queryKey } = buildInboxQueryOptions(before.params);
  writeInboxPage(queryClient, queryKey, (page) =>
    restorePageRows(page, restored, before.items),
  );
}
