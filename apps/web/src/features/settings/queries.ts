// The Instance tab's reads. The count moves with every run the Instance
// starts and resets at 00:00 UTC, so it refetches on focus and once a minute
// while the page is visible; the panel reads its relative time off the fetch.
import {
  queryOptions,
  skipToken,
  type QueryClient,
} from "@tanstack/react-query";
import {
  AllowedListQueryKeys,
  ProductQueryIds,
  ProviderModelsBounds,
  ProviderModelsQueryKeys,
  TriggerConditionsTryQueryKeys,
  type AllowedAccountCandidatesView,
  type AllowedListsView,
  type AllowedPersonView,
  type ListReposResponse,
  type SpendView,
  type TrackersView,
  type TriggerConditionsPullsView,
  type TriggerConditionsView,
} from "contract";
import type { ConnectionType } from "types";

import { request } from "../../data/request";
import {
  allowedAccountCandidatesSchema,
  allowedListsSchema,
  allowedPersonSchema,
  explanationReadingSchema,
  connectionsSchema,
  instanceConfigSchema,
  listReposSchema,
  providerModelsSchema,
  spendViewSchema,
  trackersViewSchema,
  triedPullSchema,
  triggerConditionPullsSchema,
  triggerConditionsViewSchema,
} from "./schemas";
import type {
  ExplanationReading,
  ConnectionsReadout,
  InstanceConfigReadout,
  ProviderModelsPage,
  TriedPull,
} from "./types";
import { CONNECTION_NOTICE_STALE_MS } from "./consts";
import { decideConnectionsPollMs } from "./utils";

const SPEND_POLL_MS = 60_000;

function readSpend(): Promise<SpendView> {
  return request(ProductQueryIds.READ_SPEND, { params: {} }, spendViewSchema);
}

export function buildSpendQueryOptions() {
  return queryOptions({
    queryKey: ["spend"],
    queryFn: readSpend,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: SPEND_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

function readInstanceConfig(): Promise<InstanceConfigReadout> {
  return request(
    ProductQueryIds.READ_INSTANCE_CONFIG,
    { params: {} },
    instanceConfigSchema,
  );
}

/** Another Operator can save a setting at any time, so the Instance config is read when the tab shows and on focus. */
export function buildInstanceConfigQueryOptions() {
  return queryOptions({
    queryKey: ["instance-config"],
    queryFn: readInstanceConfig,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

function readTriggerConditions(): Promise<TriggerConditionsView> {
  return request(
    ProductQueryIds.READ_TRIGGER_CONDITIONS,
    { params: {} },
    triggerConditionsViewSchema,
  );
}

/** Another Operator can save at any time, so the block is read when its sub-tab shows and on focus. */
export function buildTriggerConditionsQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "trigger-conditions"],
    queryFn: readTriggerConditions,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

function listTriggerConditionPulls(): Promise<TriggerConditionsPullsView> {
  return request(
    ProductQueryIds.LIST_TRIGGER_CONDITION_PULLS,
    { params: {} },
    triggerConditionPullsSchema,
  );
}

/** The pull requests pushed most recently, read when the sub-tab shows and on focus; their own key, so a save's refetch of the block leaves them be. */
export function buildTriggerConditionPullsQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "trigger-condition-pulls"],
    queryFn: listTriggerConditionPulls,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** A draft to try on one pull request: the block as the JSON text the route reads. */
export interface TrialRequest {
  readonly repoId: string;
  readonly prNumber: number;
  readonly draft: string;
}

function tryTriggerConditions(trial: TrialRequest): Promise<TriedPull> {
  return request(
    ProductQueryIds.TRY_TRIGGER_CONDITIONS,
    {
      params: {},
      query: {
        [TriggerConditionsTryQueryKeys.REPO_ID]: trial.repoId,
        [TriggerConditionsTryQueryKeys.PR_NUMBER]: String(trial.prNumber),
        [TriggerConditionsTryQueryKeys.DRAFT]: trial.draft,
      },
    },
    triedPullSchema,
  );
}

/**
 * Each try reads the pull request from GitHub, so it runs only when the
 * Operator presses one, never on focus or by going stale; pressing it again
 * refetches. An answer is dropped once another try replaces it, so coming
 * back to an earlier pull request reads it afresh. No trial yet reads nothing.
 */
export function buildTriggerConditionsTryQueryOptions(
  trial: TrialRequest | undefined,
) {
  return queryOptions({
    queryKey: [
      "instance-settings",
      "trigger-condition-try",
      trial?.repoId,
      trial?.prNumber,
      trial?.draft,
    ],
    queryFn:
      trial === undefined ? skipToken : () => tryTriggerConditions(trial),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

function readAllowedLists(): Promise<AllowedListsView> {
  return request(
    ProductQueryIds.READ_ALLOWED_LISTS,
    { params: {} },
    allowedListsSchema,
  );
}

/** Another Operator can save at any time, so the lists are read when their sub-tab shows and on focus. */
export function buildAllowedListsQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "allowed"],
    queryFn: readAllowedLists,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** The person at exactly this login, for the Operator to confirm; nobody, an organization and a bot all answer `not-found`. */
export function findAllowedPerson(login: string): Promise<AllowedPersonView> {
  return request(
    ProductQueryIds.FIND_ALLOWED_PERSON,
    { params: {}, query: { [AllowedListQueryKeys.LOGIN]: login } },
    allowedPersonSchema,
  );
}

function readAccountCandidates(): Promise<AllowedAccountCandidatesView> {
  return request(
    ProductQueryIds.LIST_ALLOWED_ACCOUNT_CANDIDATES,
    { params: {} },
    allowedAccountCandidatesSchema,
  );
}

/**
 * Every account the GitHub App is installed on. The read calls GitHub, so a
 * caller enables it only once the Operator asks for the accounts; its key
 * sits outside the lists' key, which every refused save re-reads.
 */
export function buildAccountCandidatesQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "account-candidates"],
    queryFn: readAccountCandidates,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

function readConnections(): Promise<ConnectionsReadout> {
  return request(
    ProductQueryIds.READ_CONNECTIONS,
    { params: {} },
    connectionsSchema,
  );
}

/**
 * Every saved secret's row. A saved key's check runs on the worker, so the
 * read asks again every few seconds while one waits; a caller enables it
 * only while its sub-tab shows, which also stops the polling.
 */
export function buildConnectionsQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "connections"],
    queryFn: readConnections,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => decideConnectionsPollMs(query.state.data),
    refetchIntervalInBackground: false,
  });
}

/**
 * Starts the failing-key band's Connections read in a loader, for an
 * Operator only, so the band renders with the page instead of shifting it.
 * The read never polls here, stays fresh as long as the band holds it, and
 * a failed one leaves the band out without failing the load.
 */
export function prefetchConnectionNotice(
  queryClient: QueryClient,
  operator: boolean,
): Promise<void> {
  if (!operator) {
    return Promise.resolve();
  }
  return queryClient.prefetchQuery({
    ...buildConnectionsQueryOptions(),
    staleTime: CONNECTION_NOTICE_STALE_MS,
    retry: false,
  });
}

/** Which page of a provider's stored models to read, and for what text. */
export interface ProviderModelsRequest {
  readonly text: string;
  readonly offset: number;
  readonly limit: number;
  readonly signal?: AbortSignal;
}

/** One page of the models the worker stored at its last check of the provider's key; the provider itself is never asked. */
export function listProviderModels(
  type: ConnectionType,
  page: ProviderModelsRequest,
): Promise<ProviderModelsPage> {
  const window = {
    [ProviderModelsQueryKeys.OFFSET]: String(page.offset),
    [ProviderModelsQueryKeys.LIMIT]: String(page.limit),
  };
  const query =
    page.text === ""
      ? window
      : { ...window, [ProviderModelsQueryKeys.TEXT]: page.text };
  const base = { params: { provider: type }, query };
  return request(
    ProductQueryIds.LIST_PROVIDER_MODELS,
    page.signal === undefined ? base : { ...base, signal: page.signal },
    providerModelsSchema,
  );
}

/** Names a provider's model search in the query cache; resetting it reads the list again. */
export function buildModelSearchKey(type: ConnectionType) {
  return ["instance-settings", "models", type] as const;
}

function readModelListState(
  type: ConnectionType,
  signal: AbortSignal,
): Promise<ProviderModelsPage> {
  const limit = ProviderModelsBounds.LIMIT_MIN;
  return listProviderModels(type, { text: "", offset: 0, limit, signal });
}

/**
 * Whether a provider has a stored list, and when it was last read: one row
 * is enough to tell. After a Refresh the caller polls it until the time
 * moves, then reads the list again; its key sits apart from the list's.
 */
export function buildModelListStateQueryOptions(type: ConnectionType) {
  return queryOptions({
    queryKey: ["instance-settings", "model-list-state", type],
    queryFn: ({ signal }) => readModelListState(type, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

function buildModelListedKeyRoot(type: ConnectionType) {
  return ["instance-settings", "model-listed", type] as const;
}

/**
 * Whether `model` is on a provider's stored list. The search answers an
 * exact id first, so its first page tells. A Refresh that lands invalidates
 * the provider's root key, so the answer follows the new list.
 */
export function buildModelListedQueryOptions(
  type: ConnectionType,
  model: string,
) {
  return queryOptions({
    queryKey: [...buildModelListedKeyRoot(type), model],
    queryFn: async ({ signal }) => {
      const limit = ProviderModelsBounds.LIMIT_DEFAULT;
      const page = await listProviderModels(type, {
        text: model,
        offset: 0,
        limit,
        signal,
      });
      return page.items.some((row) => row.id === model);
    },
    staleTime: 0,
  });
}

export interface ModelListedFilter {
  readonly queryKey: ReturnType<typeof buildModelListedKeyRoot>;
}

/** Every listed answer of one provider, for a Refresh that lands. */
export function buildModelListedFilter(
  type: ConnectionType,
): ModelListedFilter {
  return { queryKey: buildModelListedKeyRoot(type) };
}

function readTrackers(): Promise<TrackersView> {
  return request(
    ProductQueryIds.READ_TRACKERS,
    { params: {} },
    trackersViewSchema,
  );
}

/** Another Operator can save at any time, so the list is read when its sub-tab shows and on focus. */
export function buildTrackersQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "trackers"],
    queryFn: readTrackers,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

function listRepos(): Promise<ListReposResponse> {
  return request(ProductQueryIds.LIST_REPOS, { params: {} }, listReposSchema);
}

export function buildReposQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "repos"],
    queryFn: listRepos,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

function readExplanationPolicy(): Promise<ExplanationReading> {
  return request(
    ProductQueryIds.READ_EXPLANATION_POLICY,
    { params: {} },
    explanationReadingSchema,
  );
}

export function buildExplanationPolicyQueryOptions() {
  return queryOptions({
    queryKey: ["instance-settings", "explanation-policy"],
    queryFn: readExplanationPolicy,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}
