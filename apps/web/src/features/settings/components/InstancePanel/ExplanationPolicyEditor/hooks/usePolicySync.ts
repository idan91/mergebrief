import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  buildExplanationPolicyQueryOptions,
  buildInstanceConfigQueryOptions,
} from "../../../../queries";

export interface PolicySyncOptions {
  readonly shown: boolean;
  /** The revision the policy was read at; absent until it is read. */
  readonly policyRevision: string | undefined;
  /** The revision the config, which names the brief generator, was read at. */
  readonly configRevision: string;
}

/** The policy and the generator it follows come from two reads. While their revisions differ, the older one is read again. */
export function usePolicySync({
  shown,
  policyRevision,
  configRevision,
}: PolicySyncOptions): void {
  const client = useQueryClient();

  useEffect(() => {
    if (
      !shown ||
      policyRevision === undefined ||
      policyRevision === configRevision
    ) {
      return;
    }
    const policyBehind = BigInt(policyRevision) < BigInt(configRevision);
    const target = policyBehind ? configRevision : policyRevision;
    const { queryKey } = policyBehind
      ? buildExplanationPolicyQueryOptions()
      : buildInstanceConfigQueryOptions();
    const filters = { queryKey, exact: true };
    const previous = client.getQueryState(queryKey);
    const pendingRead = previous?.fetchStatus === "fetching";
    let active = true;
    async function sync() {
      await client.refetchQueries(filters, { cancelRefetch: false });
      if (!active || !pendingRead) {
        return;
      }
      // Failed and cancelled reads can leave the old data in the cache.
      const result = client.getQueryState(queryKey);
      if (
        result?.status !== "success" ||
        result.dataUpdateCount === previous?.dataUpdateCount
      ) {
        return;
      }
      if (result.data && BigInt(result.data.revision) < BigInt(target)) {
        await client.refetchQueries(filters, { cancelRefetch: false });
      }
    }
    void sync();
    return () => {
      active = false;
    };
  }, [shown, client, policyRevision, configRevision]);
}
