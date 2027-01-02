import "@tanstack/react-start/server-only";

import { createLogger, type Logger } from "logging";
import { getServerEnv } from "./env";

let cached: Logger | undefined;

export function getServerLogger(): Logger {
  if (cached === undefined) {
    cached = createLogger({ env: getServerEnv() });
  }
  return cached;
}
