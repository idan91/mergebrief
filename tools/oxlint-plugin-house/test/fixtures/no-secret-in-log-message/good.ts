import type { Logger } from "logging";

export function reportRefresh(log: Logger, token: string, usage: Usage): void {
  log.info("refreshing the grant", { token });
  log.info(`used ${String(usage.inputTokens)} input tokens`);
  log.warn(`grant refresh refused for ${usage.tokenKind}`, { token });
}

interface Usage {
  inputTokens: number;
  tokenKind: string;
}
