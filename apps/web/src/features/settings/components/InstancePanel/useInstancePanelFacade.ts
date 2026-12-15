import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { useHydrated } from "@web/hooks/useHydrated";
import { useNarrowViewport } from "@web/hooks/useNarrowViewport";

import { useFailingProviders } from "../../hooks/useFailingProviders";
import { buildInstanceConfigQueryOptions } from "../../queries";
import type { InstanceConfigReadout } from "../../types";
import { isOperatorOnlyFailure } from "../../utils";
import { useSettingSave } from "./setting-save/useSettingSave";
import {
  indexConfigEntries,
  isPassphraseOn,
  type Leftovers,
  listLeftovers,
} from "./utils";

const NO_PROVIDERS: InstanceConfigReadout["generatorProviders"] = [];
const NO_LEFTOVERS: Leftovers = { lines: [], variables: [] };

/**
 * The Instance config read behind every sub-tab. A hidden panel stays
 * mounted, so the read asks only while its tab shows. The failure shows
 * until a read answers: a refetch with no data clears the error but keeps
 * `errorUpdatedAt`. An operator-only refusal settles, as the count's does.
 * The panel also holds the one save every editor on it sends through, told
 * by the read whether the host passphrase is on, the read's revision that a
 * single-value save names, the lines and variables a moved key left, and
 * the failing keys the Connections sub-tab counts from every sub-tab.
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
  const leftovers =
    config.data === undefined ? NO_LEFTOVERS : listLeftovers(config.data);
  const failed =
    config.data === undefined && config.errorUpdatedAt > 0 && !refused;
  const save = useSettingSave(isPassphraseOn(entries));
  const failingProviders = useFailingProviders(active);

  const [retried, setRetried] = useState(false);

  function retry(): void {
    setRetried(true);
    void config.refetch();
  }

  /** Reads the config again for an editor whose save was refused as stale; false when the read failed. */
  async function refreshConfig(): Promise<boolean> {
    const answer = await config.refetch();
    return answer.isSuccess;
  }

  const narrow = useNarrowViewport();
  const hydrated = useHydrated();
  const hadFocus = useRef(false);
  // Ref cleanup runs before the keyed selector is removed, while its actual
  // focus is still observable. A previous blur to the document never counts.
  const attachSelector = useCallback((selector: HTMLDivElement | null) => {
    if (!selector) {
      return;
    }
    if (hadFocus.current) {
      const target = selector.querySelector<HTMLButtonElement>(
        'button[aria-selected="true"], button[aria-haspopup]',
      );
      target?.focus({ preventScroll: true });
    }
    return () => {
      const trigger = selector.querySelector('button[aria-expanded="true"]');
      const panelId = trigger?.getAttribute("aria-controls");
      const panel = panelId ? document.getElementById(panelId) : undefined;
      const focused = document.activeElement;
      hadFocus.current =
        selector.contains(focused) || panel?.contains(focused) === true;
    };
  }, []);

  return {
    narrow,
    hydrated,
    attachSelector,
    entries,
    /** The Instance settings revision the read is at; absent until it is read. */
    revision: config.data?.revision,
    /** The providers this instance runs, in picker order; none until it is read. */
    generatorProviders: config.data?.generatorProviders ?? NO_PROVIDERS,
    refreshConfig,
    /** The config file lines and environment variables nothing reads any more; none until it is read. */
    leftovers,
    /** How many model providers' keys in use are failing; 0 until the Connections read answers. */
    failingCount: failingProviders.length,
    failed,
    refused,
    retrying: config.isFetching,
    /** Whether the viewer asked for the read again, so what replaces the retry takes its focus. */
    retried,
    retry,
    saver: save.saver,
    signInFlow: save.signInFlow,
    passphraseFlow: save.passphraseFlow,
    continueWithGitHub: save.continueWithGitHub,
    submitPassphrase: save.submitPassphrase,
    cancelSave: save.cancel,
  };
}
