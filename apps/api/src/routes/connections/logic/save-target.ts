// What a Connection save seals and where its secret is sent, per type. A
// provider's host comes from the file's generator block, GitHub's and
// Notion's are fixed, and Jira's is built from the site label alone, so no
// free text in a body ever names the host a secret goes to.
import {
  ApiErrorCodes,
  parseConnectionSecret,
  parseJiraEmail,
  parseJiraSiteLabel,
  type SaveConnectionBody,
} from "contract";
import type { GeneratorConfig } from "generators/generator-config";
import {
  isProviderConnectionType,
  resolveConnectionHost,
} from "generators/generator-settings";
import {
  NOTION_API_ORIGIN,
  buildJiraSiteOrigin,
} from "generators/tracker-connections";
import { GITHUB_API_ORIGIN } from "github";
import { formatJiraCredential } from "persistence";
import {
  ConnectionTypes,
  JiraSiteRules,
  type ConnectionType,
} from "types/connections";
import type { Result, ValueOf } from "types/utils";

/** Why a save's body is refused, as the code the route answers. */
export const SaveTargetRefusals = {
  INVALID_REQUEST: ApiErrorCodes.INVALID_REQUEST,
  SECRET_INVALID: ApiErrorCodes.CONNECTION_SECRET_INVALID,
  SITE_INVALID: ApiErrorCodes.CONNECTION_SITE_INVALID,
  EMAIL_INVALID: ApiErrorCodes.CONNECTION_EMAIL_INVALID,
} as const;
export type SaveTargetRefusal = ValueOf<typeof SaveTargetRefusals>;

/** What the store seals: the secret as stored and the origin it is sealed for. */
export interface SaveTarget {
  readonly host: string;
  readonly secret: string;
}

/** Only Jira takes an email and a site; every other type takes the secret alone. */
function hasTypeFields(
  type: ConnectionType,
  body: SaveConnectionBody,
): boolean {
  const isJira = type === ConnectionTypes.JIRA;
  const hasEmail = body.email !== undefined;
  const hasSite = body.site !== undefined;
  return isJira ? hasEmail && hasSite : !hasEmail && !hasSite;
}

function readJiraTarget(
  body: SaveConnectionBody,
  token: string,
): Result<SaveTarget, SaveTargetRefusal> {
  const label = parseJiraSiteLabel(body.site ?? "");
  const host =
    label === undefined
      ? undefined
      : buildJiraSiteOrigin(`${label}.${JiraSiteRules.CLOUD_DOMAIN}`);
  if (host === undefined) {
    return { ok: false, error: SaveTargetRefusals.SITE_INVALID };
  }
  const email = parseJiraEmail(body.email ?? "");
  if (email === undefined) {
    return { ok: false, error: SaveTargetRefusals.EMAIL_INVALID };
  }
  return {
    ok: true,
    value: { host, secret: formatJiraCredential({ email, token }) },
  };
}

/**
 * The secret a save seals and its host, or the code a body that breaks a
 * rule answers: the fields the type takes first, then the secret, the site
 * and the email, each refused before the save rules run.
 */
export function readSaveTarget(
  type: ConnectionType,
  body: SaveConnectionBody,
  fileGenerator: GeneratorConfig,
): Result<SaveTarget, SaveTargetRefusal> {
  if (!hasTypeFields(type, body)) {
    return { ok: false, error: SaveTargetRefusals.INVALID_REQUEST };
  }
  const secret = parseConnectionSecret(body.secret);
  if (secret === undefined) {
    return { ok: false, error: SaveTargetRefusals.SECRET_INVALID };
  }
  if (type === ConnectionTypes.JIRA) {
    return readJiraTarget(body, secret);
  }
  return {
    ok: true,
    value: { host: resolveFixedHost(type, fileGenerator), secret },
  };
}

/** The host of a type whose save names none: the provider's from the file, GitHub's and Notion's fixed. */
function resolveFixedHost(
  type: ConnectionType,
  fileGenerator: GeneratorConfig,
): string {
  if (isProviderConnectionType(type)) {
    return resolveConnectionHost(type, fileGenerator);
  }
  return type === ConnectionTypes.GITHUB
    ? GITHUB_API_ORIGIN
    : NOTION_API_ORIGIN;
}
