// Who may use this instance. Closed by default: an Operator or a listed user
// needs no GitHub call, and anyone else needs an installation of the App on a
// listed account. A personal account's id is its owner's user id, so an
// Operator's own account counts as listed. The Operators come from the config
// file; the two lists are read from their source before each use.
import { ApiErrorCodes } from "contract";
import { listUserInstallations, type UserInstallation } from "github";
import type { Result } from "types/utils";
import type { AllowedAccess } from "../instance-settings/allowed-access";
import type {
  AccessibleInstallationsResolver,
  AccessibleSetFailure,
} from "../routes/auth/accessible-installations";
import type { AuthRouteDeps } from "../routes/auth/session/types";
import {
  BadGateway,
  Forbidden,
  Unauthorized,
} from "../shared-errors/api-error";
import type { RequestGitHub } from "./reviewer-binding";
import { TokenAccessFailures, type TokenAccessFailure } from "./types";

export type InstanceAccessPolicy = Pick<
  AuthRouteDeps,
  "operatorIds" | "allowedAccess"
>;

export type InstanceAccessFailure =
  | { readonly kind: "not-allowed" }
  | AccessibleSetFailure;

export interface InstanceAccessCheck {
  check(request: RequestGitHub): Promise<Result<void, InstanceAccessFailure>>;
}

const NOBODY: AllowedAccess = { users: new Set(), accounts: new Set() };

/** The two lists as they stand now; a composition with none lists nobody. */
async function readAllowed(
  policy: InstanceAccessPolicy,
): Promise<AllowedAccess> {
  const allowed = await policy.allowedAccess?.read();
  return allowed ?? NOBODY;
}

function isOperator(policy: InstanceAccessPolicy, githubId: bigint): boolean {
  return policy.operatorIds?.has(githubId) === true;
}

/** No Operator and two empty lists name nobody: a mistake to survive, not a removal. */
export async function namesAnyone(
  policy: InstanceAccessPolicy,
): Promise<boolean> {
  if ((policy.operatorIds?.size ?? 0) > 0) {
    return true;
  }
  const allowed = await readAllowed(policy);
  return allowed.users.size + allowed.accounts.size > 0;
}

/** An Operator needs no list, so the settings are read only for anyone else. */
async function isNamed(
  policy: InstanceAccessPolicy,
  viewerId: bigint,
): Promise<boolean> {
  if (isOperator(policy, viewerId)) {
    return true;
  }
  const allowed = await readAllowed(policy);
  return allowed.users.has(viewerId);
}

export async function isAccountListed(
  policy: InstanceAccessPolicy,
  accountId: bigint,
): Promise<boolean> {
  if (isOperator(policy, accountId)) {
    return true;
  }
  const allowed = await readAllowed(policy);
  return allowed.accounts.has(accountId);
}

/**
 * The lists are read after GitHub answered, so an account removed while the
 * installations were on their way no longer counts.
 */
async function reachesListedAccount(
  policy: InstanceAccessPolicy,
  installations: readonly UserInstallation[],
): Promise<boolean> {
  const allowed = await readAllowed(policy);
  return installations.some(({ accountId, suspended }) => {
    if (accountId === undefined || suspended === true) {
      return false;
    }
    return isOperator(policy, accountId) || allowed.accounts.has(accountId);
  });
}

/** The request path's check, over the shared 60 s installation cache. */
export function createInstanceAccessCheck(
  policy: InstanceAccessPolicy,
  installations: AccessibleInstallationsResolver,
): InstanceAccessCheck {
  return {
    async check(request) {
      const viewerId = request.credential.session().reviewerId;
      if (await isNamed(policy, viewerId)) {
        return { ok: true, value: undefined };
      }
      const reachable = await installations.resolve(request);
      if (!reachable.ok) {
        return reachable;
      }
      const listed = await reachesListedAccount(
        policy,
        reachable.value.installations,
      );
      if (!listed) {
        return { ok: false, error: { kind: "not-allowed" } };
      }
      return { ok: true, value: undefined };
    },
  };
}

/** The same rule on a bare token: a sign-in or a rotation holds no request credential. */
export async function checkTokenAccess(
  policy: InstanceAccessPolicy,
  accessToken: string,
  viewerId: bigint,
): Promise<Result<void, TokenAccessFailure>> {
  if (await isNamed(policy, viewerId)) {
    return { ok: true, value: undefined };
  }
  const listed = await listUserInstallations(accessToken);
  if (!listed.ok) {
    return { ok: false, error: TokenAccessFailures.UNAVAILABLE };
  }
  if (!(await reachesListedAccount(policy, listed.value))) {
    return { ok: false, error: TokenAccessFailures.NOT_ALLOWED };
  }
  return { ok: true, value: undefined };
}

/** A dead token is re-login, and an unanswered read fails closed. */
export function throwInstanceAccessFailure(
  failure: InstanceAccessFailure,
): never {
  if (failure.kind === "not-allowed") {
    throw new Forbidden(ApiErrorCodes.ACCOUNT_NOT_ALLOWED);
  }
  if (failure.kind === "auth-dead") {
    throw new Unauthorized();
  }
  throw new BadGateway(ApiErrorCodes.GITHUB_UNAVAILABLE);
}
