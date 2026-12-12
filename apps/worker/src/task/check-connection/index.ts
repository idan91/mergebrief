// The `check-connection` task: a saved key is proved with its provider
// before any run uses it. The api seals a key as a `pending` row and queues
// this job with the row's id; only here is the key opened and sent. A pass
// puts it in use and retires the key it replaces; a refusal deletes it and
// keeps the provider's words for the page, and the old key keeps working.
// Every list a provider answers is also stored, for the api's model read.
import {
  findDefaultModel,
  listProviderModels,
  redactSecrets,
  type ModelListFailure,
  type ProviderModelList,
} from "generators";
import {
  findConnectionType,
  resolveConnectionBaseUrl,
  resolveConnectionHost,
} from "generators/generator-settings";
import type { Task } from "graphile-worker";
import {
  openConnectionSecret,
  type ConnectionId,
  type SealedConnection,
} from "persistence";
import {
  ConnectionStates,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import type { Result } from "types/utils";
import { composeRunValues, nameConnection } from "../../run-settings/utils";
import {
  buildOutputSecrets,
  maskSecrets,
} from "../generate/logic/output-secret";
import { parseCheckConnectionPayload } from "../payload";
import { CHECKABLE_STATES, UNREACHABLE_ERROR } from "./consts";
import { decideCheckOutcome } from "./logic/check-outcome";
import { buildStoredList } from "./logic/stored-list";
import {
  CheckOutcomeKinds,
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
  const host = resolveConnectionHost(row.type, deps.fileGenerator);
  if (row.host !== host) {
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
  type: ConnectionType,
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
): Promise<boolean> {
  const activated = await deps.store.activate(row.id);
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
  row: SealedConnection,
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

async function checkRow(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
  job: JobAttempts,
): Promise<void> {
  const name = nameConnection(row.type);
  const secret = await openRow(deps, row);
  if (secret === undefined) {
    await rejectRow(
      deps,
      row,
      `${name} does not open on this instance, so its key was not checked: save the key again`,
    );
    return;
  }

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
  let isLanded: boolean;
  if (outcome.kind === CheckOutcomeKinds.PASS) {
    isLanded = await passRow(deps, row);
  } else {
    const secrets = [...deps.envSecrets, ...buildOutputSecrets(name, secret)];
    const error = maskSecrets(redactSecrets(outcome.error), secrets);
    isLanded = await rejectRow(deps, row, error);
  }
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
