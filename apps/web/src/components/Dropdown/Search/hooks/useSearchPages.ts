import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";

import type { DropdownSearchPage, FetchDropdownSearchPage } from "../../types";
import { buildSearchPagesQueryOptions } from "../queries";
import { buildListRows, countOptionRows, resolveSearchStatus } from "../utils";

export interface SearchSource<Row> {
  sourceKey: QueryKey;
  fetchPage: FetchDropdownSearchPage<Row>;
  getValue: (row: Row) => string;
  getGroup?: ((row: Row) => string | undefined) | undefined;
}

function readPageRows<Row>(page: DropdownSearchPage<Row>): readonly Row[] {
  return page.rows;
}

/**
 * The rows a source has answered for `text`, as one flat list, and where the
 * list stands. While the first page of a new text loads, the rows are still
 * the text before's and `stale` says so. Groups hold only while the rows
 * answer an empty field.
 */
export function useSearchPages<Row>(
  { sourceKey, fetchPage, getValue, getGroup }: SearchSource<Row>,
  text: string,
) {
  const query = useInfiniteQuery(
    buildSearchPagesQueryOptions(sourceKey, text, fetchPage),
  );
  const pages = query.data?.pages ?? [];
  const shownText = pages[0]?.text;
  const grouping = shownText === "" ? getGroup : undefined;
  const rows = buildListRows(pages.map(readPageRows), getValue, grouping);
  const optionCount = countOptionRows(rows);
  const status = resolveSearchStatus(
    {
      answered: query.data !== undefined,
      optionCount,
      hasNextPage: query.hasNextPage,
      nextPageFailed: query.isFetchNextPageError,
    },
    query.isError,
  );
  const idle = !query.isFetching && !query.isPlaceholderData;

  return {
    rows,
    pageCount: pages.length,
    optionCount,
    status,
    /** The text the rows answer. Absent until a first page lands. */
    shownText,
    stale: query.isPlaceholderData,
    /** A next page exists, nothing is on its way and the last one did not fail. */
    canLoadMore: idle && query.hasNextPage && !query.isFetchNextPageError,
    /** Asks for the next page; a page already on its way is left to land. */
    loadMore: () => query.fetchNextPage({ cancelRefetch: false }),
    reload: query.refetch,
  };
}
