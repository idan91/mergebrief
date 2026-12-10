import { useQuery } from "@tanstack/react-query";

import { buildInstanceConfigQueryOptions } from "../../queries";
import { isOperatorOnlyFailure } from "../../utils";
import { useSettingSave } from "./setting-save/useSettingSave";
import { indexConfigEntries, isPassphraseOn, listLeftovers } from "./utils";

/**
 * The Instance config read behind every sub-tab. A hidden panel stays
 * mounted, so the read asks only while its tab shows. The failure shows
 * until a read answers: a refetch with no data clears the error but keeps
 * `errorUpdatedAt`. An operator-only refusal settles, as the count's does.
 * The panel also holds the one save every editor on it sends through, told
 * by the read whether the host passphrase is on, and the config file lines
 * a moved key left, which its band names.
 */
export function useInstancePanelFacade(active: boolean) {
  const config = useQuery({
    ...buildInstanceConfigQueryOptions(),
    enabled: (query) => {
      const refusedRead = isOperatorOnlyFailure(query.state.error);
      const asks = active && !refusedRead;
      return asks;
    },
  });

  const refused = isOperatorOnlyFailure(config.error);
  const entries =
    config.data === undefined ? undefined : indexConfigEntries(config.data);
  const leftovers = config.data === undefined ? [] : listLeftovers(config.data);
  const failed =
    config.data === undefined && config.errorUpdatedAt > 0 && !refused;
  const save = useSettingSave(isPassphraseOn(entries));

  function retry(): void {
    void config.refetch();
  }

  return {
    entries,
    leftovers,
    failed,
    refused,
    retrying: config.isFetching,
    retry,
    saver: save.saver,
    signInFlow: save.signInFlow,
    passphraseFlow: save.passphraseFlow,
    continueWithGitHub: save.continueWithGitHub,
    submitPassphrase: save.submitPassphrase,
    cancelSave: save.cancel,
  };
}
