import { constants } from "node:http2";
import { Providers } from "types/generator-config";
import type { WireRoute } from "./body";
import { readShortText } from "./utils";

/** Where each provider says that a model takes no reasoning setting. */
const REFUSALS = [
  {
    provider: Providers.OPENAI,
    status: constants.HTTP_STATUS_BAD_REQUEST,
    text: "reasoning.effort",
  },
  {
    provider: Providers.OPENROUTER,
    status: constants.HTTP_STATUS_BAD_REQUEST,
    text: "reasoning",
  },
  // OpenRouter is told to use only a provider that takes every setting.
  {
    provider: Providers.OPENROUTER,
    status: constants.HTTP_STATUS_NOT_FOUND,
    text: "No endpoints found",
  },
] as const;

async function refusesEffort(
  response: Response,
  route: WireRoute,
  signal: AbortSignal,
): Promise<boolean> {
  const signs = REFUSALS.filter(
    ({ provider, status }) =>
      provider === route.provider && status === response.status,
  );
  if (!signs.length || route.effort === undefined) {
    return false;
  }
  const reply = await readShortText(response, signal);
  return signs.some(({ text }) => reply?.includes(text));
}

interface SentRequest {
  readonly response: Response;
  /** The route as sent, without an effort when the model takes none. */
  readonly route: WireRoute;
}

/**
 * Sends a request, and once more without its effort when the model has no
 * reasoning setting. The provider refuses such a request before any model
 * runs, so only the second one costs anything.
 */
export async function sendWithEffort(
  route: WireRoute,
  signal: AbortSignal,
  send: (route: WireRoute) => Promise<Response>,
): Promise<SentRequest> {
  const response = await send(route);
  const refused = await refusesEffort(response, route, signal);
  signal.throwIfAborted();
  if (!refused) {
    return { response, route };
  }
  const { effort: _refused, ...plain } = route;
  return { response: await send(plain), route: plain };
}
