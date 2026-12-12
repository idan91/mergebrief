import {
  infiniteQueryOptions,
  keepPreviousData,
  type InfiniteData,
  type QueryKey,
} from "@tanstack/react-query";

import type { FetchDropdownSearchPage } from "../types";
import { SEARCH_PAGES_KEY, SEARCH_PAGES_STALE_MS } from "./consts";
import type { AnsweredSearchPage } from "./types";

/**
 * A source's pages for one text. Each text is its own query, so an answer to
 * text the reader typed past lands in a cache entry nothing shows, and its
 * request is aborted once nothing reads it. The rows of the text before stay
 * as placeholder until the first page of the new one answers. Loaded pages
 * are read again only when the caller invalidates the source's key: not on a
 * reopen, a window focus, or a return to a text already searched.
 */
export function buildSearchPagesQueryOptions<Row>(
  sourceKey: QueryKey,
  text: string,
  fetchPage: FetchDropdownSearchPage<Row>,
) {
  return infiniteQueryOptions<
    AnsweredSearchPage<Row>,
    Error,
    InfiniteData<AnsweredSearchPage<Row>, string | undefined>,
    QueryKey,
    string | undefined
  >({
    queryKey: [...sourceKey, SEARCH_PAGES_KEY, text],
    queryFn: async ({ pageParam, signal }) => {
      const page = await fetchPage({ text, cursor: pageParam, signal });
      return { ...page, text };
    },
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    placeholderData: keepPreviousData,
    staleTime: SEARCH_PAGES_STALE_MS,
    refetchOnWindowFocus: false,
  });
}
