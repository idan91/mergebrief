import { ProductActionIds } from "contract";

import { apiFetch } from "../../data/apiFetch";
import { request } from "../../data/request";

const LOGOUT_PATH = "/api/auth/logout";

/** Whether the server ended the session; a refused or unreachable route did not. */
export async function postLogout(): Promise<boolean> {
  try {
    const response = await apiFetch(LOGOUT_PATH, {
      method: "POST",
      unauthorizedIsSignedOut: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Whether the server ended every session of the viewer, this one included. */
export async function revokeSessions(): Promise<boolean> {
  try {
    await request(ProductActionIds.REVOKE_SESSIONS, {
      params: {},
      unauthorizedIsSignedOut: true,
    });
    return true;
  } catch {
    return false;
  }
}
