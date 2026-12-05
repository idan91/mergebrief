import { useCallback, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { DIFF_VIEW_NOTICES } from "@web/components/DiffRows/consts";
import { DiffTimeoutNotice } from "@web/features/brief";
import { useMergedRef } from "@web/hooks/useMergedRef";
import { TokenPlanProvider } from "@web/hooks/useTokenPlan";
import { FilesReadStates, type FilesReading } from "../files-reading/types";
import { useFocusHandOffRef } from "../files-reading/useFocusHandOffRef";
import { useFocusReleaseRef } from "../files-reading/useFocusReleaseRef";
import { formatFilesTally, readOpen } from "../files-reading/utils";
import { FileRow } from "./FileRow";
import { FilesToolbar } from "./FilesToolbar";
import { findLandedControl } from "./FilesToolbar/utils";
import { ListSkeleton } from "./ListSkeleton";
import { trackLastFileHeight } from "./utils";
import styles from "./DiffList.module.scss";

export interface DiffListProps {
  reading: FilesReading;
}

/** Read-only whole-PR diff for the wait page: every changed file the filter leaves as one row of one list. */
export function DiffList({ reading }: DiffListProps) {
  const { t } = useTranslation();
  const { state, landing, summary, files, tally } = reading;
  const tallyLine = formatFilesTally(t, tally);
  const { filesRef: landedRef, findListFocusTarget } = reading;
  // A read that lands or fails replaces the list: focus held in it goes to the
  // landed control standing where the held one stood, else to the filter that
  // lands, else to what the failed read left. Both names keep one identity
  // for the page's life, so the ref below never detaches between renders.
  const findNextFocus = useCallback(
    (held: Element) =>
      findLandedControl(landedRef.current, held) ?? findListFocusTarget(),
    [landedRef, findListFocusTarget],
  );
  const handOffRef = useFocusHandOffRef<HTMLDivElement>(findNextFocus);
  const filesRef = useMergedRef(reading.filesRef, handOffRef);
  // A further push takes the note away: focus held on it goes to the diff that lands.
  const releaseRef = useFocusReleaseRef<HTMLParagraphElement>(
    landing.releaseFocus,
  );
  const noteRef = useMergedRef(reading.unavailableRef, releaseRef);
  const viewNotice =
    reading.viewNotice === undefined
      ? null
      : t(DIFF_VIEW_NOTICES[reading.viewNotice]);

  let body: ReactNode;
  if (state === FilesReadStates.PENDING) {
    body = (
      <div className={styles["files"]} ref={handOffRef}>
        <FilesToolbar
          allOpen={reading.allOpen}
          filterRef={reading.listFilterRef}
          fitsTwoSides={reading.fitsTwoSides}
          onChangeQuery={reading.changeQuery}
          onToggleAll={reading.toggleAll}
          onToggleView={reading.toggleView}
          pending
          query={reading.query}
          root={summary.root}
          tallyLine={tallyLine}
          totals={reading.totals}
          viewTarget={reading.viewTarget}
        />
        <ListSkeleton view={reading.view} />
      </div>
    );
  } else if (landing.retry !== undefined) {
    body = (
      <DiffTimeoutNotice retry={landing.retry} retryRef={reading.retryRef} />
    );
  } else if (state === FilesReadStates.UNAVAILABLE) {
    body = (
      <p className={styles["note"]} ref={noteRef} tabIndex={-1}>
        {t("pulls.wait.diffUnavailable")}
      </p>
    );
  } else {
    body = (
      <TokenPlanProvider
        briefKey={reading.planKey}
        chunkSizes={summary.chunkSizes}
      >
        <div
          className={styles["files"]}
          data-state={reading.arrival.state}
          data-testid="diff-files"
          onAnimationEnd={reading.arrival.endArrival}
          ref={filesRef}
          tabIndex={-1}
        >
          <FilesToolbar
            allOpen={reading.allOpen}
            filterRef={reading.listFilterRef}
            fitsTwoSides={reading.fitsTwoSides}
            onChangeQuery={reading.changeQuery}
            onToggleAll={reading.toggleAll}
            onToggleView={reading.toggleView}
            query={reading.query}
            root={summary.root}
            tallyLine={tallyLine}
            totals={reading.totals}
            viewTarget={reading.viewTarget}
          />
          {files.length === 0 ? (
            <p className={styles["empty"]}>
              {t("pulls.wait.files.noMatchFor", { query: reading.shownQuery })}
            </p>
          ) : (
            <ul className={styles["list"]} ref={trackLastFileHeight}>
              {files.map((file) => {
                const open = readOpen(
                  reading.openByPath,
                  file.path,
                  summary.opensByDefault,
                );
                return (
                  <FileRow
                    file={file}
                    key={file.path}
                    largestChange={summary.largestChange}
                    onReleaseFocus={landing.releaseFocus}
                    onToggle={reading.toggleFile}
                    open={open}
                    root={summary.root}
                    view={reading.view}
                  />
                );
              })}
            </ul>
          )}
          <p aria-live="polite" className="sr-only" data-testid="files-tally">
            {tally.isFiltering ? tallyLine : null}
          </p>
          <p
            aria-live="polite"
            className="sr-only"
            data-testid="diff-view-notice"
          >
            {viewNotice}
          </p>
        </div>
      </TokenPlanProvider>
    );
  }

  return (
    <>
      {body}
      <p className="sr-only" role="status">
        {landing.announcement}
      </p>
    </>
  );
}
