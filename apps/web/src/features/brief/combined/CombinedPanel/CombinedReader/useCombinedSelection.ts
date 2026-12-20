import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CombinedViewStates } from "contract";
import {
  buildCombinedEvidenceQueryOptions,
  buildCombinedHistoryQueryOptions,
} from "../../queries";
import type { CombinedReaderProps } from ".";
import { lostAccess } from "./utils";

export function useCombinedSelection({
  scope,
  resultId,
  view,
}: CombinedReaderProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState({
    from: resultId,
    id: resultId ?? view.result?.id,
  });
  if (selection.from !== resultId) {
    setSelection({ from: resultId, id: resultId ?? view.result?.id });
  }
  const direct = selection.id === view.result?.id;
  const canReadSaved =
    !!resultId || !!view.result || view.state === CombinedViewStates.HISTORICAL;
  const evidenceId = direct || !canReadSaved ? "" : (selection.id ?? "");
  const history = useQuery(buildCombinedHistoryQueryOptions(scope, expanded));
  const evidence = useQuery(
    buildCombinedEvidenceQueryOptions(scope, evidenceId),
  );
  const accessLost = lostAccess(history.error) || lostAccess(evidence.error);
  const saved = evidence.isSuccess ? evidence.data : undefined;
  const choice = direct ? view.result : saved;
  const selected = accessLost ? undefined : choice;
  const historical =
    selected && !selected.current
      ? t("combined.history.original", {
          revision: selected.headIndex,
          base: selected.baseSha,
          head: selected.headSha,
        })
      : undefined;
  const historyAvailable =
    view.state === CombinedViewStates.HISTORICAL || !!view.result;
  const entries = history.isSuccess
    ? history.data.results.map((item) => ({
        id: item.id,
        label: t("combined.history.entry", {
          revision: item.headIndex,
          id: item.id,
        }),
        pressed: selection.id === item.id,
      }))
    : [];
  const empty = history.isError || (history.isSuccess && !entries.length);
  const currentId = view.result?.id;
  const currentAvailable =
    currentId && selection.id !== currentId
      ? () => select(currentId)
      : undefined;
  const unavailable = !!evidenceId && !selected && !evidence.isFetching;
  function select(id: string) {
    setSelection({ from: resultId, id });
  }
  return {
    expanded,
    toggle: () => setExpanded((value) => !value),
    historyAvailable,
    entries,
    select,
    historical,
    selected,
    empty,
    currentAvailable,
    unavailable,
    accessLost,
  };
}
