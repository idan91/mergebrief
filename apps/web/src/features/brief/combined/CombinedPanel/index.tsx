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
  renderResult: (result: CombinedResult) => ReactNode;
}
export function CombinedPanel({
  scope,
  renderResult,
  resultId,
}: CombinedPanelProps) {
  const { t } = useTranslation();
  const query = useQuery(buildCombinedQueryOptions(scope));
  const view = query.isSuccess ? query.data : undefined;
  if (
    !view?.enabled ||
    view.state === CombinedViewStates.DISABLED ||
    view.state === UnknownValues.UNKNOWN
  ) {
    return resultId && !query.isPending ? (
      <p role="status">{t("combined.history.missing")}</p>
    ) : null;
  }

  if (view.state === CombinedViewStates.ORDINARY_ONLY && !resultId) {
    return null;
  }
  const key = JSON.stringify(scope);
  return (
    <div className={styles["panel"]}>
      <CombinedReader
        key={key}
        view={view}
        scope={scope}
        renderResult={renderResult}
        resultId={resultId}
      />
    </div>
  );
}
