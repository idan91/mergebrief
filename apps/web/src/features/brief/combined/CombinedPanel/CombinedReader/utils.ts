import { ApiError } from "@web/data/apiFetch";
import { HttpStatuses } from "types/http";
export function lostAccess(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const denied =
    error.status === HttpStatuses.NOT_FOUND ||
    error.status === HttpStatuses.UNAUTHORIZED ||
    error.status === HttpStatuses.FORBIDDEN;
  return denied;
}
