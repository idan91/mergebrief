import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "../../../Button";
import { DROPDOWN_SEARCH_PAGE_SIZE } from "../../consts";
import { SearchStatuses, type SearchStatus as Status } from "../types";
import { SearchLoadingRows } from "./LoadingRows";
import styles from "./Status.module.scss";

/** How many rows wait for the next page. */
const NEXT_PAGE_LOADING_ROWS = 1;

export interface SearchStatusProps {
  status: Status;
  /** What the list says about its rows; absent while the first page loads. */
  message: string | undefined;
  /** Goes on the row a next page loads into: the page is asked for once it is seen. */
  endRef: RefObject<HTMLDivElement | null>;
  onRetry: () => void;
}

/**
 * What follows the list's rows: the rows a page is loading into, a failure
 * with the way to ask again, or the line that says nothing matches. Nothing
 * once every row is loaded.
 */
export function SearchStatus({
  status,
  message,
  endRef,
  onRetry,
}: SearchStatusProps) {
  const { t } = useTranslation();

  switch (status) {
    case SearchStatuses.LOADING: {
      return (
        <SearchLoadingRows
          count={DROPDOWN_SEARCH_PAGE_SIZE}
          label={t("shell.dropdownSearch.loading")}
        />
      );
    }
    case SearchStatuses.MORE: {
      return (
        <div ref={endRef}>
          <SearchLoadingRows
            count={NEXT_PAGE_LOADING_ROWS}
            label={t("shell.dropdownSearch.loadingMore")}
          />
        </div>
      );
    }
    case SearchStatuses.FAILED:
    case SearchStatuses.MORE_FAILED: {
      return (
        <div className={styles["failure"]}>
          <p className={styles["message"]}>{message}</p>
          <Button size={ButtonSizes.SM} onClick={onRetry}>
            {t("shell.dropdownSearch.retry")}
          </Button>
        </div>
      );
    }
    case SearchStatuses.EMPTY: {
      return <p className={styles["empty"]}>{message}</p>;
    }
    case SearchStatuses.COMPLETE: {
      return null;
    }
  }
}
