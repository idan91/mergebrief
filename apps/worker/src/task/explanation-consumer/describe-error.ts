import { readMessageLines } from "logging";

const STACK_FRAME = /^\s+(at .+)$/m;

/**
 * What an error says, for a log line. One the JavaScript engine throws can
 * quote the value it failed on, a piece of the model's reply included, so it
 * is named by its class and the place in the code. Only `fetch` gives such an
 * error a cause.
 */
export function describeError(error: unknown): string {
  const isEngineError =
    error instanceof TypeError ||
    error instanceof SyntaxError ||
    error instanceof RangeError;
  if (!isEngineError || error.cause !== undefined) {
    return readMessageLines(error);
  }

  const { name, message, stack = "" } = error;
  const frames = stack.slice(stack.indexOf(message) + message.length);
  const place = STACK_FRAME.exec(frames)?.[1];
  return place === undefined ? name : `${name} ${place}`;
}
