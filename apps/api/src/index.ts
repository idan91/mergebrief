// Package entry point, routes are internal wiring, never exported.
export { createApp } from "./app";
export type { ApiApp } from "./app";
export type { AppDeps } from "./routes";
// The audit knobs the composition root reads from persistence config.
export type { AuditEmitConfig } from "./product-operations/audit";

// The serialized token-refresh orchestrator: called by the authz middleware
// on a GitHub 401.
export { RefreshErrorCodes } from "./routes/auth/session/types";
export {
  derivePrincipalFromApiToken,
  derivePrincipalFromSession,
} from "./routes/auth/session/logic/principal";
export { refreshSessionToken } from "./routes/auth/session/logic/refresh";
export type { AuthDeps } from "./routes/auth/session/types";
