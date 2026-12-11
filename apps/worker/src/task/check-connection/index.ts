// The `check-connection` task: a saved key is proved with its provider
// before any run uses it. The api seals a key as a `pending` row and queues
// this job with the row's id; only here is the key opened and sent. A pass
// puts it in use and retires the key it replaces; a refusal deletes it and
// keeps the provider's words for the page, and the old key keeps working.
// Every list a provider answers is also stored, for the api's model read.
// The URL fallback token is proved by GitHub naming its owner, which its
// pass records as the one account the token serves.
import {
  findDefaultModel,
  listProviderModels,
  redactSecrets,
  type ModelListFailure,
  type ProviderModelList,
} from "generators";
import {
  findConnectionType,
  isProviderConnectionType,
  resolveConnectionBaseUrl,
} from "generators/generator-settings";
import { readJiraSite } from "generators/tracker-connections";
import { isOperatorToken, isTokenRefusal, type GitHubApiError } from "github";
import type { Task } from "graphile-worker";
import {
  openConnectionSecret,
  parseJiraCredential,
  type ConnectionId,
  type ReviewerId,
  type SealedConnection,
} from "persistence";
import {
  ConnectionStates,
  ConnectionTypes,
  TrackerConnectionTypes,
  type ConnectionState,
  type ConnectionType,
  type ProviderConnectionType,
} from "types/connections";
import type { Result } from "types/utils";
import { resolveOpenHost } from "../../connections/host";
import { readSecretPart } from "../../connections/secret";
import {
  composeRunValues,
  nameConnection,
  nameSecret,
} from "../../run-settings/utils";
import {
  buildOutputSecrets,
  maskSecrets,
} from "../generate/logic/output-secret";
import { parseCheckConnectionPayload } from "../payload";
import { CHECKABLE_STATES, UNREACHABLE_ERROR } from "./consts";
import { decideCheckOutcome } from "./logic/check-outcome";
import { buildStoredList } from "./logic/stored-list";
import { checkJiraAccount, checkNotionToken } from "./logic/tracker-check";
import {
  CheckOutcomeKinds,
  type CheckOutcome,
  type CheckConnectionTaskDeps,
  type JobAttempts,
} from "./types";

/** How a log line names the row: by type and id, never anything of its secret. */
interface RowFields {
  readonly connectionType: ConnectionType;
  readonly connectionId: ConnectionId;
}

function nameRow(row: SealedConnection): RowFields {
  return { connectionType: row.type, connectionId: row.id };
}

/** Thrown so graphile retries. Its message is stored on the job row, so it holds no provider text. */
class ProviderUnreachableError extends Error {
  constructor(type: ConnectionType) {
    super(
      `check-connection: the provider of ${nameConnection(type)} could not be reached`,
    );
    this.name = "ProviderUnreachableError";
  }
}

/**
 * The secret, opened under the host in effect now and never the row's own
 * column: a key saved for another host is not sent to this one.
 */
async function openRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
): Promise<string | undefined> {
  const host = resolveOpenHost(row, deps.fileGenerator);
  if (host === undefined || row.host !== host) {
    return undefined;
  }
  const secret = await openConnectionSecret(deps.keyProvider, { ...row, host });
  return secret.ok ? secret.value : undefined;
}

/**
 * The model the key must be able to use: the one the instance generates on,
 * while this row's provider is the one in effect. Another provider's key is
 * proved by its list alone.
 */
async function readCheckedModel(
  deps: CheckConnectionTaskDeps,
  type: ProviderConnectionType,
): Promise<string | undefined> {
  const reading = await deps.settings.read();
  const { values } = composeRunValues(deps.fileGenerator, reading);
  if (!values.ok) {
    return undefined;
  }
  const { generator } = values.value;
  if (findConnectionType(generator.provider) !== type) {
    return undefined;
  }
  return generator.model ?? findDefaultModel(type);
}

function describeRejectedState(state: ConnectionState | undefined): string {
  if (state === ConnectionStates.REJECTED) {
    return "its key is deleted";
  }
  if (state === ConnectionStates.FAILING) {
    return "it is marked failing";
  }
  return "the row changed meanwhile";
}

/** Answers whether the verdict landed: false when the row was replaced or removed meanwhile. */
async function rejectRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  error: string,
): Promise<boolean> {
  const state = await deps.store.reject(row.id, error);
  deps.log.warn(
    `a Connection's key did not pass its check: ${describeRejectedState(state)}`,
    { evt: "connection.check", outcome: "rejected", ...nameRow(row), state },
  );
  return state !== undefined;
}

/** Answers whether the verdict landed: false when the row was replaced or removed meanwhile. */
async function passRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  ownerId?: ReviewerId,
): Promise<boolean> {
  const activated = await deps.store.activate(row.id, ownerId);
  const outcome = activated ? "passed" : "stood-down";
  deps.log.info(
    activated
      ? "a Connection's key passed its check and is the key in use"
      : "a Connection's key passed its check, but the row was replaced or removed meanwhile",
    { evt: "connection.check", outcome, ...nameRow(row) },
  );
  return activated;
}

/**
 * The provider did not answer. An attempt with retries left throws, so
 * graphile tries again. The last attempt ends the wait: a pending key is
 * rejected with a plain text, and a key in use keeps its state, since an
 * outage says nothing about it.
 */
async function giveUpOrRetry(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  job: JobAttempts,
): Promise<void> {
  const isLastAttempt = job.attempts >= job.max_attempts;
  if (!isLastAttempt) {
    throw new ProviderUnreachableError(row.type);
  }
  if (row.state === ConnectionStates.PENDING) {
    await rejectRow(deps, row, UNREACHABLE_ERROR);
    return;
  }
  deps.log.warn(
    "a Connection's provider could not be reached, so the key in use was not checked",
    { evt: "connection.check", outcome: "unreachable", ...nameRow(row) },
  );
}

/** A thrown list is no answer of the provider's: it is tried again like an outage. */
async function listModels(
  deps: CheckConnectionTaskDeps,
  row: ProviderRow,
  secret: string,
  model: string | undefined,
): Promise<Result<ProviderModelList, ModelListFailure> | undefined> {
  try {
    return await listProviderModels({
      type: row.type,
      apiKey: secret,
      baseUrl: resolveConnectionBaseUrl(row.type, deps.fileGenerator),
      model,
      fetch: deps.fetch,
      maxRetries: deps.maxRetries,
    });
  } catch {
    return undefined;
  }
}

/** A provider's row: proved by its model list, which is stored once the verdict lands. */
type ProviderRow = SealedConnection & { readonly type: ProviderConnectionType };

function isProviderRow(row: SealedConnection): row is ProviderRow {
  return isProviderConnectionType(row.type);
}

/** Masks the row's own secret and the env's out of a refusal before it is stored. */
function maskRefusal(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  secret: string,
  error: string,
): string {
  const name = nameConnection(row.type);
  const secrets = [
    ...deps.envSecrets,
    ...buildOutputSecrets(name, readSecretPart(row.type, secret)),
  ];
  return maskSecrets(redactSecrets(error), secrets);
}

async function checkProviderRow(
  deps: CheckConnectionTaskDeps,
  row: ProviderRow,
  secret: string,
  job: JobAttempts,
): Promise<void> {
  const model = await readCheckedModel(deps, row.type);
  const listed = await listModels(deps, row, secret, model);
  if (listed === undefined) {
    await giveUpOrRetry(deps, row, job);
    return;
  }
  const outcome = decideCheckOutcome(listed, model);
  if (outcome.kind === CheckOutcomeKinds.RETRY) {
    await giveUpOrRetry(deps, row, job);
    return;
  }
  const isLanded =
    outcome.kind === CheckOutcomeKinds.PASS
      ? await passRow(deps, row)
      : await rejectRow(
          deps,
          row,
          maskRefusal(deps, row, secret, outcome.error),
        );
  if (listed.ok && isLanded) {
    // The list is the provider's whatever the key's verdict on one model: a
    // list that did not answer stores nothing and the stored rows stay. It
    // is stored after the verdict, so a write that fails never holds a key
    // pending: the retry finds the row settled. A check that stood down
    // stores nothing, and the store stores nothing for a row replaced or
    // removed between the verdict and the write.
    await deps.models.replace(
      row,
      buildStoredList(row.type, listed.value.models),
    );
  }
}

/** A tracker's verdict, from its API's cheapest authenticated read. */
function decideTrackerOutcome(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  secret: string,
): Promise<CheckOutcome> {
  if (row.type === TrackerConnectionTypes.NOTION) {
    return checkNotionToken(deps.trackers.notion, secret);
  }
  const site = readJiraSite(row.host);
  const credential = parseJiraCredential(secret);
  if (site === undefined || credential === undefined) {
    return Promise.resolve({
      kind: CheckOutcomeKinds.REJECT,
      error: `${nameConnection(row.type)} holds no account this instance reads: save the account again`,
    });
  }
  return checkJiraAccount(deps.trackers.jira, site, credential);
}

/** A tracker's row: its verdict is all a check writes. */
async function checkTrackerRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  secret: string,
  job: JobAttempts,
): Promise<void> {
  const outcome = await decideTrackerOutcome(deps, row, secret);
  if (outcome.kind === CheckOutcomeKinds.RETRY) {
    await giveUpOrRetry(deps, row, job);
    return;
  }
  if (outcome.kind === CheckOutcomeKinds.REJECT) {
    await rejectRow(deps, row, maskRefusal(deps, row, secret, outcome.error));
    return;
  }
  if (outcome.warning !== undefined) {
    deps.log.warn(outcome.warning, {
      evt: "connection.check",
      outcome: "passed",
      ...nameRow(row),
    });
  }
  await passRow(deps, row);
}

/** GitHub's refusal, by its kind alone: nothing GitHub wrote, nothing of the token. */
function describeTokenRefusal(error: GitHubApiError): string {
  return `GitHub refused the token (${error.code}): save a token GitHub accepts`;
}

/** The URL fallback token's row: a pass records the account GitHub names as the one it serves. */
async function checkFallbackTokenRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  secret: string,
  job: JobAttempts,
): Promise<void> {
  if (!isOperatorToken(secret)) {
    await rejectRow(
      deps,
      row,
      "the github Connection holds no token: save the token again",
    );
    return;
  }
  const owner = await deps.github.readTokenOwner(secret);
  if (owner.ok) {
    await passRow(deps, row, owner.value);
    return;
  }
  if (isTokenRefusal(owner.error)) {
    await rejectRow(deps, row, describeTokenRefusal(owner.error));
    return;
  }
  await giveUpOrRetry(deps, row, job);
}

async function checkRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  job: JobAttempts,
): Promise<void> {
  const secret = await openRow(deps, row);
  if (secret === undefined) {
    const noun = nameSecret(row.type);
    await rejectRow(
      deps,
      row,
      `${nameConnection(row.type)} does not open on this instance, so its ${noun} was not checked: save the ${noun} again`,
    );
    return;
  }
  if (isProviderRow(row)) {
    await checkProviderRow(deps, row, secret, job);
    return;
  }
  if (row.type === ConnectionTypes.GITHUB) {
    await checkFallbackTokenRow(deps, row, secret, job);
    return;
  }
  await checkTrackerRow(deps, row, secret, job);
}

export function createCheckConnectionTask(deps: CheckConnectionTaskDeps): Task {
  return async function checkConnection(payload, helpers): Promise<void> {
    const id = parseCheckConnectionPayload(payload);
    if (!id.ok) {
      // A payload that does not parse never will: dropped, not retried.
      deps.log.error(
        `check-connection: malformed payload dropped: ${id.error}`,
      );
      return;
    }
    const row = await deps.store.findSealed(id.value);
    const isCheckable =
      row !== undefined && CHECKABLE_STATES.includes(row.state);
    if (!isCheckable) {
      // Replaced, removed or already checked: nothing is left to prove.
      deps.log.debug("check-connection: the row is gone or already checked", {
        evt: "connection.check",
        outcome: "stood-down",
        connectionId: id.value,
      });
      return;
    }
    await checkRow(deps, row, helpers.job);
  };
}
