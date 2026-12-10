// The accounts the App is installed on, read on the App's own JWT: every
// installation, not one person's share of them.
import type { Result } from "types/utils";
import { z } from "zod/v4";
import type { AppClient } from "../auth/app";
import {
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import { runWithinDeadline, type ConfirmationReadOptions } from "./deadline";

const CONTEXT = "list app installation accounts";
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
/** A person waits on this read with a page open. */
const APP_INSTALLATIONS_READ_TIMEOUT_MS = 8_000;

/** A user or an organization the App is installed on. */
export interface AppInstallationAccount {
  /** Rename-proof; what `allowed.accounts` matches. */
  readonly id: bigint;
  readonly login: string;
  readonly avatarUrl?: string;
}

// `account` is a user or organization (`login`), an enterprise (`slug`), or
// null once the target is gone. Only the first carries an id an allowed list
// can match, so the other two are left out, never a failure.
const installationSchema = z.object({
  account: z
    .union([
      z.object({
        id: z.number().int().positive(),
        login: z.string().min(1),
        avatar_url: z.string().optional(),
      }),
      z.object({ slug: z.string().min(1) }),
    ])
    .nullable(),
});
const pageSchema = z.array(installationSchema);

type Installation = z.infer<typeof installationSchema>;

function shapeAccount(
  installation: Installation,
): AppInstallationAccount | undefined {
  const { account } = installation;
  if (account === null || !("id" in account)) {
    return undefined;
  }
  const { id, login } = account;
  const avatarUrl = account.avatar_url;
  if (avatarUrl === undefined || avatarUrl === "") {
    return { id: BigInt(id), login };
  }
  return { id: BigInt(id), login, avatarUrl };
}

/** octokit's `paginate` drops per-request options, so the pages loop by hand. */
async function collectAccounts(
  app: AppClient,
  signal: AbortSignal,
): Promise<AppInstallationAccount[] | undefined> {
  const accounts: AppInstallationAccount[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    // oxlint-disable-next-line no-await-in-loop -- a short page is the only sign of the last one.
    const response = await app.octokit.request("GET /app/installations", {
      per_page: PAGE_SIZE,
      page,
      request: { signal },
    });
    const body: unknown = response.data;
    const parsed = pageSchema.safeParse(body);
    if (!parsed.success) {
      return undefined;
    }
    for (const installation of parsed.data) {
      const account = shapeAccount(installation);
      if (account !== undefined) {
        accounts.push(account);
      }
    }
    if (parsed.data.length < PAGE_SIZE) {
      return accounts;
    }
  }
  return undefined;
}

/**
 * Every user and organization the App is installed on, suspended ones
 * included, in GitHub's order. An off-shape page refuses the whole list.
 */
export async function listAppInstallationAccounts(
  app: AppClient,
  options: ConfirmationReadOptions = {},
): Promise<Result<AppInstallationAccount[], GitHubApiError>> {
  try {
    const accounts = await runWithinDeadline(
      (signal) => collectAccounts(app, signal),
      options.deadlineMs ?? APP_INSTALLATIONS_READ_TIMEOUT_MS,
    );
    if (accounts === undefined) {
      return { ok: false, error: unexpectedResponseError(CONTEXT) };
    }
    return { ok: true, value: accounts };
  } catch (error) {
    return { ok: false, error: mapRequestError(error, CONTEXT) };
  }
}
