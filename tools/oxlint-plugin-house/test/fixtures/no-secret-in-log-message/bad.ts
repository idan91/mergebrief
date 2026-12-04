import type { Logger } from "logging";

export function reportRefresh(log: Logger, token: string, deps: Deps): void {
  log.info(`refreshing the grant with ${token}`);
  log.warn(`operator PAT ${deps.operatorToken} was refused`);
  log.error("cannot reach " + deps.databaseUrl);
  log.debug(`client ${deps.github?.clientSecret ?? ""} loaded`);
  log.info(`provider key ${deps.apiKey}, cookie ${deps.sessionCookie}`);
  log.info("grant " + token + " refreshed");
  log.warn(`provider key ${deps.apiKey!} rejected`);
  log.error(`operator ${deps.OPERATOR_TOKEN} refused`);
  log.error(`provider ${deps.api_key} refused`);
}

interface Deps {
  operatorToken: string;
  databaseUrl: string;
  apiKey?: string;
  sessionCookie: string;
  github?: { clientSecret: string };
  OPERATOR_TOKEN: string;
  api_key: string;
}
