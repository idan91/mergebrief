import { useQueryClient } from "@tanstack/react-query";
import type { Mutable } from "types/utils";

import { buildViewerQueryOptions } from "../queries";
import { ViewerStates, type ViewerSignIn, type ViewerState } from "../types";

function shapeViewerSignIn(
  viewer: ViewerState | undefined,
): ViewerSignIn | undefined {
  if (viewer?.kind !== ViewerStates.SIGNED_IN) {
    return undefined;
  }
  const signIn: Mutable<ViewerSignIn> = {};
  if (viewer.id !== undefined) {
    signIn.id = viewer.id;
  }
  if (viewer.login !== undefined) {
    signIn.login = viewer.login;
  }
  if (viewer.signedInAt !== undefined) {
    signIn.signedInAtMs = Date.parse(viewer.signedInAt);
  }
  return signIn;
}

export interface ViewerSignInReads {
  /** As the cached session read has it, with no request. */
  readonly readCached: () => ViewerSignIn | undefined;
  /** Asks the server again; nobody when the session ended or the read failed. */
  readonly readFresh: () => Promise<ViewerSignIn | undefined>;
}

/** Who this browser session signed in as and when, for a page that waits on a sign-in in another window. */
export function useViewerSignIn(): ViewerSignInReads {
  const queryClient = useQueryClient();

  function readCached(): ViewerSignIn | undefined {
    const viewer = queryClient.getQueryData(buildViewerQueryOptions().queryKey);
    return shapeViewerSignIn(viewer);
  }

  async function readFresh(): Promise<ViewerSignIn | undefined> {
    try {
      const viewer = await queryClient.fetchQuery({
        ...buildViewerQueryOptions(),
        staleTime: 0,
      });
      return shapeViewerSignIn(viewer);
    } catch {
      // A failed read confirms nobody; the caller says the sign-in could not be confirmed.
      return undefined;
    }
  }

  return { readCached, readFresh };
}
