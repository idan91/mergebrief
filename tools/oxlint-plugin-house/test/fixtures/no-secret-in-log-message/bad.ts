import type { Logger } from "logging";

export function reportRefresh(log: Logger, token: string, deps: Deps): void {
  log.info(`refreshing the grant with ${token}`);
  log.warn(`operator PAT ${deps.operatorToken} was refused`);
  log.error("cannot reach " + deps.databaseUrl);
  log.debug(`client ${deps.github?.clientSecret ?? ""} loaded`);
  log.info(`provider key ${deps.apiKey}, cookie ${deps.sessionCookie}`);
}

interface Deps {
  operatorToken: string;
  databaseUrl: string;
  apiKey: string;
  sessionCookie: string;
  github?: { clientSecret: string };
}
