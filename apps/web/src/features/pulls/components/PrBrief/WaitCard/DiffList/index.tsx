import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { DiffViews } from "@web/components/DiffRows/types";
import { DiffTimeoutNotice } from "@web/features/brief";
import { useMergedRef } from "@web/hooks/useMergedRef";
import { TokenPlanProvider } from "@web/hooks/useTokenPlan";
import { FilesReadStates, type FilesReading } from "../files-reading/types";
import { useFocusHandOffRef } from "../files-reading/useFocusHandOffRef";
import { useFocusReleaseRef } from "../files-reading/useFocusReleaseRef";
import { formatFilesTally, readOpen } from "../files-reading/utils";
import { FileRow } from "./FileRow";
import { FilesToolbar } from "./FilesToolbar";
import styles from "./DiffList.module.scss";

/** What the page says once the reader has switched to a view. */
const VIEW_NOTICES = {
  [DiffViews.SPLIT]: "brief.diff.viewSplit",
  [DiffViews.UNIFIED]: "brief.diff.viewUnified",
} as const;

export interface DiffListProps {
  reading: FilesReading;
}

/** Read-only whole-PR diff for the wait page: every changed file the filter leaves as one row of one list. */
export function DiffList({ reading }: DiffListProps) {
  const { t } = useTranslation();
  const { state, landing, summary, files, tally } = reading;
  const tallyLine = formatFilesTally(t, tally);
  // A read that fails takes the files away: focus held in them goes to what it left.
  const handOffRef = useFocusHandOffRef<HTMLDivElement>(
    reading.findFailedReadTarget,
  );
  const filesRef = useMergedRef(reading.filesRef, handOffRef);
  // A further push takes the note away: focus held on it goes to the diff that lands.
  const releaseRef = useFocusReleaseRef<HTMLParagraphElement>(
    landing.releaseFocus,
  );
  const noteRef = useMergedRef(reading.unavailableRef, releaseRef);
  const viewNotice =
    reading.viewNotice === undefined
      ? null
      : t(VIEW_NOTICES[reading.viewNotice]);

  let body: ReactNode;
  if (state === FilesReadStates.PENDING) {
    body = <p className={styles["note"]}>{t("pulls.wait.diffLoading")}</p>;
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
          data-testid="diff-files"
          ref={filesRef}
          tabIndex={-1}
        >
          <FilesToolbar
            allOpen={reading.allOpen}
            canSwitchView={reading.canSwitchView}
            filterRef={reading.listFilterRef}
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
            <ul className={styles["list"]}>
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
