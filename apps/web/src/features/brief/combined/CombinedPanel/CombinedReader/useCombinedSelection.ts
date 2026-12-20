import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CombinedViewStates } from "contract";
import {
  buildCombinedEvidenceQueryOptions,
  buildCombinedHistoryQueryOptions,
} from "../../queries";
import type { CombinedReaderProps } from ".";
import { lostAccess } from "./utils";

export function useCombinedSelection(
  { scope, resultId, view, open }: CombinedReaderProps,
  denied: boolean,
  dismiss: () => void,
  previousId: string | undefined,
) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState({
    from: resultId,
    id: resultId ?? view.result?.id,
  });
  const [opening, setOpening] = useState(false);
  const [missing, setMissing] = useState(false);
  const token = useRef(0);
  if (selection.from !== resultId) {
    setSelection({ from: resultId, id: resultId ?? view.result?.id });
  }
  const direct = selection.id === view.result?.id;
  const canReadSaved =
    !!resultId || !!view.result || view.state === CombinedViewStates.HISTORICAL;
  const evidenceId =
    direct || denied || !canReadSaved ? "" : (selection.id ?? "");
  const history = useQuery(
    buildCombinedHistoryQueryOptions(scope, expanded && !denied),
  );
  const evidence = useQuery(
    buildCombinedEvidenceQueryOptions(scope, evidenceId),
  );
  const accessLost =
    denied || lostAccess(history.error) || lostAccess(evidence.error);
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
    token.current++;
    setSelection({ from: resultId, id });
    setMissing(false);
  }
  async function openExplanation() {
    const requested = ++token.current;
    setOpening(true);
    const loaded = await open();
    setOpening(false);
    if (token.current !== requested) {
      return;
    }
    const fresh = loaded && loaded.id !== previousId;
    setMissing(!fresh);
    if (fresh) {
      dismiss();
      setSelection((old) =>
        old.from === resultId ? { from: resultId, id: loaded.id } : old,
      );
    }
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
    openExplanation,
    opening,
    missing,
    accessLost,
  };
}
