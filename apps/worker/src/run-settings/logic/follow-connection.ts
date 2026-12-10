// One reading's generator for an API provider. A call the provider refuses
// as `provider-auth` reads the Connection again, once: a key replaced since
// the claim builds a new generator and the call is repeated on it; the same
// key marks its Connection `failing` and the refusal stands.
import {
  GeneratorError,
  GeneratorErrorKinds,
  type Generator,
} from "generators";
import type { ActiveGenerator, FollowConnectionDeps } from "../types";
import { findLiveConnection } from "../utils";
import { markConnectionFailing } from "./mark-failing";

/** Read at each check: a signal aborts while a call is in flight. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function isAuthFailure(error: unknown): error is GeneratorError {
  return (
    error instanceof GeneratorError && error.kind === GeneratorErrorKinds.AUTH
  );
}

export function followConnection(
  deps: FollowConnectionDeps,
  first: ActiveGenerator,
): Generator {
  let active = first;
  let replacing: Promise<ActiveGenerator | undefined> | undefined;

  async function replaceRefused(
    refused: ActiveGenerator,
    error: GeneratorError,
  ): Promise<ActiveGenerator | undefined> {
    const connections = await deps.connections.read();
    const live = findLiveConnection(deps.type, connections.opened);
    if (live === undefined) {
      return undefined;
    }
    if (live.id === refused.connectionId) {
      await markConnectionFailing(deps, refused, error.message);
      return undefined;
    }
    try {
      active = await deps.buildOn(connections);
    } catch {
      // The run ends on the refusal it met; the next claim's reading names why the new key does not build.
      deps.log.warn(
        "run settings: the Connection's key was replaced, and no generator builds on the new one",
        { connectionType: deps.type, connectionId: live.id },
      );
      return undefined;
    }
    return active;
  }

  /** Calls refused together share one reading; a call refused on a generator already replaced takes the newer one. */
  function findReplacement(
    refused: ActiveGenerator,
    error: GeneratorError,
  ): Promise<ActiveGenerator | undefined> {
    if (active !== refused) {
      return Promise.resolve(active);
    }
    replacing ??= replaceRefused(refused, error).finally(() => {
      replacing = undefined;
    });
    return replacing;
  }

  return {
    origin: (effort) => active.generator.origin(effort),
    async generate(req) {
      const used = active;
      try {
        return await used.generator.generate(req);
      } catch (error) {
        if (!isAuthFailure(error) || isAborted(req.signal)) {
          throw error;
        }
        const replacement = await findReplacement(used, error);
        if (replacement === undefined) {
          throw error;
        }
        // The one repeat. A refusal of the new key marks its Connection too, and stands.
        try {
          return await replacement.generator.generate(req);
        } catch (repeated) {
          if (isAuthFailure(repeated) && !isAborted(req.signal)) {
            await markConnectionFailing(deps, replacement, repeated.message);
          }
          throw repeated;
        }
      }
    },
  };
}
