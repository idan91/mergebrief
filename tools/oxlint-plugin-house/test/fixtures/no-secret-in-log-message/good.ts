import type { Logger } from "logging";

export function reportRefresh(
  log: Logger,
  token: string,
  operatorToken: string,
  usage: Usage,
): void {
  log.info("refreshing the grant");
  log.info("refreshing the grant", { token });
  log.warn("operator token refused", { token: operatorToken });
  log.info(`used ${String(usage.inputTokens)} input tokens`);
  log.warn(`grant refresh refused for ${usage.tokenKind}`, { token });
}

interface Usage {
  inputTokens: number;
  tokenKind: string;
}
