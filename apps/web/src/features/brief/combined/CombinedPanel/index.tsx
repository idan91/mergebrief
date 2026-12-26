import { useQuery } from "@tanstack/react-query";
import { CombinedViewStates, type CombinedResult } from "contract";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { UnknownValues } from "@web/utils/open-enum/types";
import { buildCombinedQueryOptions } from "../queries";
import type { CombinedScope } from "../types";
import { CombinedReader } from "./CombinedReader";
import styles from "./CombinedPanel.module.scss";

export interface CombinedPanelProps {
  scope: CombinedScope;
  resultId?: string | undefined;
  readOnly?: boolean;
  operator?: boolean;
  announce: (message: string) => void;
  renderResult: (result: CombinedResult) => ReactNode;
}
export function CombinedPanel({
  scope,
  renderResult,
  announce,
  resultId,
  readOnly = false,
  operator = false,
}: CombinedPanelProps) {
  const { t } = useTranslation();
  const query = useQuery(buildCombinedQueryOptions(scope));
  const view = query.isSuccess ? query.data : undefined;
  const disabled = view?.state === CombinedViewStates.DISABLED && !view.enabled;
  if (operator && disabled && !resultId) {
    return (
      <div className={styles["panel"]}>
        <p role="status">{t("combined.reason.operatorDisabled")}</p>
      </div>
    );
  }
  if (
    !view?.enabled ||
    view.state === CombinedViewStates.DISABLED ||
    view.state === UnknownValues.UNKNOWN
  ) {
    return resultId && !query.isPending ? (
      <p role="status">{t("combined.history.missing")}</p>
    ) : null;
  }

  async function open() {
    const refreshed = await query.refetch();
    return refreshed.isSuccess ? refreshed.data.result : undefined;
  }
  const key = JSON.stringify(scope);
  return (
    <div
      className={styles["panel"]}
      data-ordinary={
        view.state === CombinedViewStates.ORDINARY_ONLY || undefined
      }
    >
      <CombinedReader
        key={key}
        view={view}
        scope={scope}
        announce={announce}
        open={open}
        renderResult={renderResult}
        resultId={resultId}
        readOnly={readOnly}
        refreshing={query.isFetching}
      />
    </div>
  );
}
