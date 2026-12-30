import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { useAskAgain } from "@web/hooks/useAskAgain";
import { buildPrMetaQueryOptions } from "../queries";

/**
 * Asks for the pull request again under its error screen, which stays put
 * until there is something else to show.
 */
export function useAskForPullAgain(
  error: unknown,
  repoId: string,
  prNumber: number,
): void {
  const queryClient = useQueryClient();
  const router = useRouter();
  const gaveUpEarly = error instanceof ApiError && error.gaveUpEarly;

  useAskAgain(gaveUpEarly, async (init, signal) => {
    try {
      await queryClient.fetchQuery({
        ...buildPrMetaQueryOptions(repoId, prNumber, init),
        staleTime: 0,
      });
    } catch (failure) {
      const isOutage =
        failure instanceof ApiError &&
        failure.code === ApiErrorCodes.GITHUB_UNAVAILABLE;
      if (isOutage) {
        return failure.gaveUpEarly;
      }
    }
    if (!signal.aborted) {
      await router.invalidate();
    }
    return false;
  });
}
