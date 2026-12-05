import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { DiffTimeoutNotice } from "@web/features/brief";
import { TokenPlanProvider } from "@web/hooks/useTokenPlan";
import type { Span } from "../../../../utils/briefRouteState";
import { FileRow } from "./FileRow";
import { FilesToolbar } from "./FilesToolbar";
import { useDiffListFacade } from "./useDiffListFacade";
import { readOpen } from "./utils";
import styles from "./DiffList.module.scss";

export interface DiffListProps {
  repoId: string;
  prNumber: number;
  span: Span;
}

/** Read-only whole-PR diff for the wait page: every changed file as one row of one list. */
export function DiffList({ repoId, prNumber, span }: DiffListProps) {
  const { t } = useTranslation();
  const {
    isPending,
    isUnavailable,
    landing,
    files,
    summary,
    planKey,
    openByPath,
    allOpen,
    toggleFile,
    toggleAll,
    filesRef,
    unavailableRef,
  } = useDiffListFacade({ repoId, prNumber, span });

  let body: ReactNode;
  if (isPending) {
    body = <p className={styles["note"]}>{t("pulls.wait.diffLoading")}</p>;
  } else if (landing.retry !== undefined) {
    body = <DiffTimeoutNotice retry={landing.retry} />;
  } else if (isUnavailable) {
    body = (
      <p className={styles["note"]} ref={unavailableRef} tabIndex={-1}>
        {t("pulls.wait.diffUnavailable")}
      </p>
    );
  } else {
    body = (
      <TokenPlanProvider briefKey={planKey} chunkSizes={summary.chunkSizes}>
        <div className={styles["files"]} ref={filesRef} tabIndex={-1}>
          <FilesToolbar
            allOpen={allOpen}
            onToggleAll={toggleAll}
            root={summary.root}
            totals={summary.totals}
          />
          <ul className={styles["list"]}>
            {files.map((file) => {
              const open = readOpen(
                openByPath,
                file.path,
                summary.opensByDefault,
              );
              return (
                <FileRow
                  file={file}
                  key={file.path}
                  largestChange={summary.largestChange}
                  onToggle={toggleFile}
                  open={open}
                  root={summary.root}
                />
              );
            })}
          </ul>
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
