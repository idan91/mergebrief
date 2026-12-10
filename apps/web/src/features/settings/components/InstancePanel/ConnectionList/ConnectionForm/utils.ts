import {
  parseConnectionSecret,
  parseJiraEmail,
  parseJiraSiteLabel,
  type SaveConnectionBody,
} from "contract";
import type { TFunction } from "i18next";

import type { ListNotice } from "../../allowed-lists/types";
import { EMAIL_INVALID, SITE_INVALID } from "../../connections/consts";
import {
  ConnectionFields,
  type ConnectionField,
} from "../../connections/types";
import type {
  CheckedConnectionForm,
  ConnectionFormRules,
  ConnectionFormText,
} from "./types";

/**
 * The form checked as the server checks a save: the secret always, and a
 * Jira save's site label and account email. The body carries each value as
 * it is stored, trimmed and the site lowercased; any refusal sends nothing.
 */
export function checkConnectionForm(
  text: ConnectionFormText,
  rules: ConnectionFormRules,
): CheckedConnectionForm {
  const secret = parseConnectionSecret(text.secret);
  const problems: Partial<Record<ConnectionField, ListNotice>> = {};
  if (secret === undefined) {
    problems[ConnectionFields.SECRET] = rules.copy.secretInvalid;
  }
  if (!rules.isJira) {
    const body = secret === undefined ? undefined : { secret };
    return { body, problems };
  }
  const site = parseJiraSiteLabel(text.site);
  const email = parseJiraEmail(text.email);
  if (site === undefined) {
    problems[ConnectionFields.SITE] = SITE_INVALID;
  }
  if (email === undefined) {
    problems[ConnectionFields.EMAIL] = EMAIL_INVALID;
  }
  const isComplete =
    secret !== undefined && site !== undefined && email !== undefined;
  const body: SaveConnectionBody | undefined = isComplete
    ? { secret, email, site }
    : undefined;
  return { body, problems };
}

/** A field's refusal in words; empty while it has none, so its alert stays in the tree. */
export function sayFieldProblem(
  t: TFunction,
  problem: ListNotice | undefined,
): string {
  return problem === undefined ? "" : t(problem.key, problem.values);
}
