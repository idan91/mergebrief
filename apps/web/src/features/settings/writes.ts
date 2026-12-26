// The saves the Instance tab sends. Each throws its `ApiError`; the caller
// sends one at a time. A settings save names the revision of the reading it
// saved from; a Connection write names none, and the newest wins. A save
// that loosens the guard (an add, a raised or lifted daily cap, a changed
// generator provider or model, a wider link fetching, a shorter retention
// window, every Connection write) carries the host passphrase where one is set: in its header, never
// the address or the body.
import type { ExplanationPolicy } from "brief-core/explanation-policy";
import {
  AllowedListQueryKeys,
  TrackerQueryKeys,
  encodeSettingsPassphrase,
  ProductActionIds,
  SETTINGS_PASSPHRASE_HEADER,
  type AddAllowedAccountBody,
  type AddAllowedPersonBody,
  type AllowedEntryAddedResponse,
  type AllowedEntryRemovedResponse,
  type AttachmentLimitsSavedResponse,
  type DailyCapSavedResponse,
  type SaveConnectionBody,
  type DraftDebounceSavedResponse,
  type JiraLinkHostsSavedResponse,
  type LinkFetchSavedResponse,
  type ProductActionId,
  type RetentionSavedResponse,
  type SetAttachmentLimitsBody,
  type SetDailyCapBody,
  type SetDraftDebounceBody,
  type SetGeneratorBody,
  type SetGeneratorKnobBody,
  type SetJiraLinkHostsBody,
  type SetLinkFetchBody,
  type SetRetentionBody,
  type SetTriggerConditionsBody,
  type SetUpdateCheckBody,
  type SaveTrackerBody,
  type TrackerRemovedResponse,
  type TrackerSavedResponse,
  type TriggerConditionsView,
  type UpdateCheckSavedResponse,
} from "contract";

import { request } from "../../data/request";
import type { ApiRequest } from "../../data/request/types";
import type { ConnectionType } from "types/connections";
import type { FullRegeneration } from "types/generator-config";

import {
  allowedEntryAddedSchema,
  allowedEntryRemovedSchema,
  attachmentLimitsSavedSchema,
  explanationSavedSchema,
  connectionSchema,
  connectionsSchema,
  dailyCapSavedSchema,
  draftDebounceSavedSchema,
  generatorSavedSchema,
  jiraLinkHostsSavedSchema,
  linkFetchSavedSchema,
  retentionSavedSchema,
  trackerRemovedSchema,
  trackerSavedSchema,
  triggerConditionsViewSchema,
  updateCheckSavedSchema,
} from "./schemas";
import type {
  AllowedEntryRemoval,
  ExplanationReading,
  ConnectionEntry,
  ConnectionsReadout,
  GeneratorSavedReceipt,
} from "./types";

function withPassphrase<Id extends ProductActionId>(
  args: ApiRequest<Id>,
  passphrase: string | undefined,
): ApiRequest<Id> {
  if (passphrase === undefined) {
    return args;
  }
  const encoded = encodeSettingsPassphrase(passphrase);
  return { ...args, headers: { [SETTINGS_PASSPHRASE_HEADER]: encoded } };
}

export function addAllowedPerson(
  body: AddAllowedPersonBody,
  passphrase?: string,
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_PERSON,
    withPassphrase({ params: {}, body }, passphrase),
    allowedEntryAddedSchema,
  );
}

export function removeAllowedPerson(
  removal: AllowedEntryRemoval,
): Promise<AllowedEntryRemovedResponse> {
  return request(
    ProductActionIds.REMOVE_ALLOWED_PERSON,
    {
      params: { entryId: removal.entryId },
      query: { [AllowedListQueryKeys.READ_REVISION]: removal.readRevision },
    },
    allowedEntryRemovedSchema,
  );
}

export function addAllowedAccount(
  body: AddAllowedAccountBody,
  passphrase?: string,
): Promise<AllowedEntryAddedResponse> {
  return request(
    ProductActionIds.ADD_ALLOWED_ACCOUNT,
    withPassphrase({ params: {}, body }, passphrase),
    allowedEntryAddedSchema,
  );
}

export function removeAllowedAccount(
  removal: AllowedEntryRemoval,
): Promise<AllowedEntryRemovedResponse> {
  return request(
    ProductActionIds.REMOVE_ALLOWED_ACCOUNT,
    {
      params: { entryId: removal.entryId },
      query: { [AllowedListQueryKeys.READ_REVISION]: removal.readRevision },
    },
    allowedEntryRemovedSchema,
  );
}

export function setDailyCap(
  body: SetDailyCapBody,
  passphrase?: string,
): Promise<DailyCapSavedResponse> {
  return request(
    ProductActionIds.SET_DAILY_CAP,
    withPassphrase({ params: {}, body }, passphrase),
    dailyCapSavedSchema,
  );
}

export function setDraftDebounce(
  body: SetDraftDebounceBody,
): Promise<DraftDebounceSavedResponse> {
  return request(
    ProductActionIds.SET_DRAFT_DEBOUNCE,
    { params: {}, body },
    draftDebounceSavedSchema,
  );
}

/** Saves the provider, its model and its effort together; a changed provider or model loosens the guard. */
export function setGenerator(
  body: SetGeneratorBody,
  passphrase?: string,
): Promise<GeneratorSavedReceipt> {
  return request(
    ProductActionIds.SET_GENERATOR,
    withPassphrase({ params: {}, body }, passphrase),
    generatorSavedSchema,
  );
}

/** Saves the whole trigger conditions block, or none; a condition only holds a push back, so no block carries the passphrase. */
export function setTriggerConditions(
  body: SetTriggerConditionsBody,
): Promise<TriggerConditionsView> {
  return request(
    ProductActionIds.SET_TRIGGER_CONDITIONS,
    { params: {}, body },
    triggerConditionsViewSchema,
  );
}

type GeneratorKnobActionId =
  | typeof ProductActionIds.SET_FULL_REGENERATION
  | typeof ProductActionIds.SET_DETAIL_CONCURRENCY
  | typeof ProductActionIds.SET_HUGE_SPAN_RATIO
  | typeof ProductActionIds.SET_REVISION_NARRATIVE
  | typeof ProductActionIds.SET_FORCE_MULTI_CALL
  | typeof ProductActionIds.SET_HARD_TIMEOUT
  | typeof ProductActionIds.SET_INACTIVITY_TIMEOUT
  | typeof ProductActionIds.SET_KILL_GRACE;

/** A generator knob or CLI timer; none moves a guard, so none carries the passphrase. `null` saves the default. */
function setGeneratorKnob<Value extends FullRegeneration | number | boolean>(
  id: GeneratorKnobActionId,
  body: SetGeneratorKnobBody<Value>,
): Promise<GeneratorSavedReceipt> {
  return request(id, { params: {}, body }, generatorSavedSchema);
}

export function setFullRegeneration(
  body: SetGeneratorKnobBody<FullRegeneration>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_FULL_REGENERATION, body);
}

export function setDetailConcurrency(
  body: SetGeneratorKnobBody<number>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_DETAIL_CONCURRENCY, body);
}

export function setHugeSpanRatio(
  body: SetGeneratorKnobBody<number>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_HUGE_SPAN_RATIO, body);
}

export function setRevisionNarrative(
  body: SetGeneratorKnobBody<boolean>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_REVISION_NARRATIVE, body);
}

export function setForceMultiCall(
  body: SetGeneratorKnobBody<boolean>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_FORCE_MULTI_CALL, body);
}

/** The three CLI timers, in milliseconds; refused where the instance runs no CLI provider. */
export function setHardTimeout(
  body: SetGeneratorKnobBody<number>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_HARD_TIMEOUT, body);
}

export function setInactivityTimeout(
  body: SetGeneratorKnobBody<number>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_INACTIVITY_TIMEOUT, body);
}

export function setKillGrace(
  body: SetGeneratorKnobBody<number>,
): Promise<GeneratorSavedReceipt> {
  return setGeneratorKnob(ProductActionIds.SET_KILL_GRACE, body);
}

/** Queues the worker's check of the provider's key in use, which stores its model list again; answers before the list moves. */
export async function refreshProviderModels(
  type: ConnectionType,
): Promise<void> {
  await request(ProductActionIds.REFRESH_PROVIDER_MODELS, {
    params: { provider: type },
  });
}

/** The link fetching form, saved whole; a wider mode or a new host carries the passphrase. */
export function setLinkFetch(
  body: SetLinkFetchBody,
  passphrase?: string,
): Promise<LinkFetchSavedResponse> {
  return request(
    ProductActionIds.SET_LINK_FETCH,
    withPassphrase({ params: {}, body }, passphrase),
    linkFetchSavedSchema,
  );
}

/** The four attachment limits, saved together; they never loosen the guard, so no passphrase rides them. */
export function setAttachmentLimits(
  body: SetAttachmentLimitsBody,
): Promise<AttachmentLimitsSavedResponse> {
  return request(
    ProductActionIds.SET_ATTACHMENT_LIMITS,
    { params: {}, body },
    attachmentLimitsSavedSchema,
  );
}

export type RetentionActionId =
  | typeof ProductActionIds.SET_PULL_REQUEST_RETENTION
  | typeof ProductActionIds.SET_AUDIT_RETENTION;

/** A retention window in days, or `null` for keep forever; a shorter window carries the passphrase. The save deletes nothing: the next nightly purge does. */
export function setRetention(
  id: RetentionActionId,
  body: SetRetentionBody,
  passphrase?: string,
): Promise<RetentionSavedResponse> {
  return request(
    id,
    withPassphrase({ params: {}, body }, passphrase),
    retentionSavedSchema,
  );
}

/** The update check switch; it never loosens the guard, so no passphrase rides it. */
export function setUpdateCheck(
  body: SetUpdateCheckBody,
): Promise<UpdateCheckSavedResponse> {
  return request(
    ProductActionIds.SET_UPDATE_CHECK,
    { params: {}, body },
    updateCheckSavedSchema,
  );
}

/** The Jira link hosts, saved whole; they never loosen the guard, so no passphrase rides them. */
export function setJiraLinkHosts(
  body: SetJiraLinkHostsBody,
): Promise<JiraLinkHostsSavedResponse> {
  return request(
    ProductActionIds.SET_JIRA_LINK_HOSTS,
    { params: {}, body },
    jiraLinkHostsSavedSchema,
  );
}

/** Seals the key as the type's row waiting for its check; the answer is that row, never the key. */
export function saveConnection(
  type: ConnectionType,
  body: SaveConnectionBody,
  passphrase?: string,
): Promise<ConnectionEntry> {
  return request(
    ProductActionIds.SAVE_CONNECTION,
    withPassphrase({ params: { type }, body }, passphrase),
    connectionSchema,
  );
}

/** Retires the type's key in use and deletes one waiting or refused; answers every row left. */
export function removeConnection(
  type: ConnectionType,
  passphrase?: string,
): Promise<ConnectionsReadout> {
  return request(
    ProductActionIds.REMOVE_CONNECTION,
    withPassphrase({ params: { type } }, passphrase),
    connectionsSchema,
  );
}

/** A new tracker; it widens what runs read, so it carries the passphrase. */
export function addTracker(
  body: SaveTrackerBody,
  passphrase?: string,
): Promise<TrackerSavedResponse> {
  return request(
    ProductActionIds.ADD_TRACKER,
    withPassphrase({ params: {}, body }, passphrase),
    trackerSavedSchema,
  );
}

/** A tracker's new fields; the entry comes back under a new id. */
export function changeTracker(
  entryId: string,
  body: SaveTrackerBody,
  passphrase?: string,
): Promise<TrackerSavedResponse> {
  return request(
    ProductActionIds.CHANGE_TRACKER,
    withPassphrase({ params: { entryId }, body }, passphrase),
    trackerSavedSchema,
  );
}

/** A removal narrows what runs read, so no passphrase rides it. */
export function removeTracker(
  removal: AllowedEntryRemoval,
): Promise<TrackerRemovedResponse> {
  return request(
    ProductActionIds.REMOVE_TRACKER,
    {
      params: { entryId: removal.entryId },
      query: { [TrackerQueryKeys.READ_REVISION]: removal.readRevision },
    },
    trackerRemovedSchema,
  );
}

export function setExplanationPolicy(
  value: ExplanationPolicy,
  readRevision: string,
  passphrase: string | undefined,
): Promise<ExplanationReading> {
  return request(
    ProductActionIds.SET_EXPLANATION_POLICY,
    withPassphrase({ params: {}, body: { value, readRevision } }, passphrase),
    explanationSavedSchema,
  );
}
