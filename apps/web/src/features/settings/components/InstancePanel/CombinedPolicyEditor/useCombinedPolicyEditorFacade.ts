import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CombinedModes,
  decideCombinedEffect,
  generatorRoute,
  type CombinedMode,
  type CombinedPolicy,
} from "brief-core/combined-policy";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { isProvider } from "@web/utils/provider-brand";
import {
  buildCombinedPolicyQueryOptions,
  buildInstanceConfigQueryOptions,
  buildReposQueryOptions,
} from "../../../queries";
import { setCombinedPolicy } from "../../../writes";
import { CLEAN_ROW, VALUE_CHANGED_UNREAD } from "../value-save/consts";
import {
  RowOutcomeKinds,
  type RowState,
  type ValueReading,
} from "../value-save/types";
import {
  clearOutcome,
  editDraft,
  explainValueSaveFailure,
  isDirtyEdit,
  isStaleRefusal,
  markProblem,
  markStale,
  pickLiveEdit,
  settleSaved,
} from "../value-save/utils";
import { POLICY_COPY, UNSET_POLICY } from "./consts";
import { usePolicySync } from "./hooks/usePolicySync";
import type { CombinedPolicyEditorProps } from ".";
import type { PolicyDraft, RouteDraft } from "./types";
import {
  describePolicy,
  describeRepositoryChange,
  findDraftProblem,
  isModelInvalid,
  isSamePolicy,
  parsePolicyDraft,
  toPolicyDraft,
  toRouteDraft,
} from "./utils";

export interface CombinedPolicyEditorOptions extends CombinedPolicyEditorProps {
  /** Holds the mode's options; focus lands on the chosen one. */
  readonly modeRef: RefObject<HTMLDivElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

type PolicyRow = RowState<PolicyDraft, CombinedPolicy>;

/**
 * The explanation settings as one save. The form follows the policy read
 * until something changes, and a save names the revision its draft began
 * on. Turning explanations on, reaching more repositories or changing the
 * model loosens the setting, so that save asks for the host passphrase where
 * one is set.
 */
export function useCombinedPolicyEditorFacade({
  generator,
  revision,
  saver,
  shown,
  refreshConfig,
  modeRef,
  saveRef,
}: CombinedPolicyEditorOptions) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const options = buildCombinedPolicyQueryOptions();
  const query = useQuery({ ...options, enabled: shown });
  const repos = useQuery({ ...buildReposQueryOptions(), enabled: shown });
  const [state, setState] = useState<PolicyRow>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const [searchText, setSearchText] = useState("");
  const focusesMode = useRef(false);
  // A refused save settles after a read, and the draft may have moved meanwhile.
  const committedState = useCommittedRef(state);
  const guardId = useId();

  const policyRevision = query.data?.revision;
  usePolicySync({ shown, policyRevision, configRevision: revision });
  const syncing = policyRevision !== undefined && policyRevision !== revision;
  const read: ValueReading<CombinedPolicy> = {
    value: query.data?.value ?? UNSET_POLICY,
    revision: policyRevision ?? revision,
  };
  const liveEdit = pickLiveEdit(
    state.edit,
    read,
    parsePolicyDraft,
    isSamePolicy,
  );
  const changed =
    liveEdit !== undefined &&
    isDirtyEdit(liveEdit, parsePolicyDraft, isSamePolicy);
  // A later read that holds the same policy only moves the revision a save names.
  const overtaken =
    liveEdit !== undefined && !isSamePolicy(liveEdit.base.value, read.value);
  const base = overtaken ? liveEdit.base : read;
  const draft =
    liveEdit?.draft ?? toPolicyDraft(read.value, toRouteDraft(generator));
  const listing = draft.mode !== CombinedModes.OFF && !draft.allRepositories;
  const searching = listing && searchText !== "";
  const dirty = changed || searching;
  const parsed = parsePolicyDraft(draft);
  const problem = findDraftProblem(draft, {
    hasGenerator: generatorRoute(generator) !== undefined,
    searching,
  });
  const savable = parsed.ok && problem === undefined && !syncing;
  const { outcome } = state;
  useUnsavedComposerText(guardId, dirty);

  // The mode may only take focus once this render has drawn it.
  useEffect(() => {
    if (!focusesMode.current) {
      return;
    }
    focusesMode.current = false;
    modeRef.current
      ?.querySelector<HTMLInputElement>("input[type='radio']:checked")
      ?.focus();
  });

  function nameRepository(repoId: string): string {
    const listed = repos.isSuccess ? repos.data.repos : [];
    const repo = listed.find((item) => item.repoId === repoId);
    return repo?.fullName ?? t("instance.combined.repo", { id: repoId });
  }

  function edit(change: Partial<PolicyDraft>): void {
    setState(editDraft(liveEdit, { ...draft, ...change }, read));
  }

  function chooseMode(mode: CombinedMode): void {
    edit({ mode });
  }

  function chooseScope(allRepositories: boolean): void {
    setSearchText("");
    edit({ allRepositories });
  }

  function editRepositories(repositories: readonly string[]): void {
    edit({ repositories });
  }

  function followGenerator(followsGenerator: boolean): void {
    edit({ followsGenerator });
  }

  function editRoute(change: Partial<RouteDraft>): void {
    edit({ route: { ...draft.route, ...change } });
  }

  function chooseProvider(provider: string): void {
    if (!isProvider(provider) || provider === draft.route.provider) {
      return;
    }
    const { model } = toRouteDraft({ provider });
    editRoute({ provider, model });
  }

  /** The form follows the read again, with focus on the mode. */
  function reset(): void {
    focusesMode.current = true;
    setSearchText("");
    setState(CLEAN_ROW);
  }

  function cancel(): void {
    if (!sending) {
      reset();
    }
  }

  function reviewOwn(): void {
    focusesMode.current = true;
    setState(clearOutcome);
  }

  async function sendMarked<Answer>(
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    setSending(true);
    try {
      return await send();
    } finally {
      setSending(false);
    }
  }

  async function settleStaleRefusal(): Promise<void> {
    const [refreshed, policy] = await sendMarked(() =>
      Promise.all([refreshConfig(), query.refetch()]),
    );
    if (!refreshed || !policy.isSuccess) {
      setState((current) => markProblem(current, VALUE_CHANGED_UNREAD));
      return;
    }
    const { value, revision: freshRevision } = policy.data;
    const fresh = { value: value ?? UNSET_POLICY, revision: freshRevision };
    const settled = markStale(
      committedState.current,
      fresh,
      parsePolicyDraft,
      isSamePolicy,
    );
    focusesMode.current = settled.outcome === undefined;
    setState(settled);
  }

  function settleRefusal(error: unknown): void {
    if (isStaleRefusal(error)) {
      void settleStaleRefusal();
      return;
    }
    const notice = explainValueSaveFailure(error, POLICY_COPY);
    setState((current) => markProblem(current, notice));
  }

  function submit(): void {
    // A stale refusal is answered by its two buttons, not by Enter in a field.
    const awaitsChoice = outcome?.kind === RowOutcomeKinds.STALE;
    const held = sending || saver.busy || awaitsChoice || !savable;
    if (held || !changed || !parsed.ok) {
      return;
    }
    const next = parsed.value;
    const sentDraft = draft;
    setState(clearOutcome);
    saver.submit({
      guardId,
      opener: saveRef.current ?? undefined,
      summary: t("instance.combined.summary", {
        from: describePolicy(t, base.value, generator),
        to: describePolicy(t, next, generator),
      }),
      readBack: describeRepositoryChange(t, base.value, next, nameRepository),
      effect: decideCombinedEffect(base.value, next),
      send: (passphrase) =>
        sendMarked(() => setCombinedPolicy(next, base.revision, passphrase)),
      onSaved: (answer) => {
        void client.cancelQueries({ queryKey: options.queryKey });
        client.setQueryData(options.queryKey, answer);
        void client.invalidateQueries({
          queryKey: buildInstanceConfigQueryOptions().queryKey,
        });
        const settled = settleSaved(committedState.current, sentDraft, {
          value: next,
          revision: answer.revision,
        });
        // Focus moves only onto a form that is done; one still being edited keeps it.
        focusesMode.current = settled.edit === undefined;
        setState(settled);
      },
      onFailed: settleRefusal,
    });
  }

  const stale =
    outcome?.kind === RowOutcomeKinds.STALE && parsed.ok
      ? {
          theirs: describePolicy(t, outcome.theirs, generator),
          mine: describePolicy(t, parsed.value, generator),
          detail: describeRepositoryChange(
            t,
            outcome.theirs,
            parsed.value,
            nameRepository,
          ),
        }
      : undefined;
  const saved = outcome?.kind === RowOutcomeKinds.SAVED && !dirty;

  return {
    draft,
    dirty,
    failed: query.isError,
    loading: query.data === undefined,
    /** The generator the form names is being read again; the note says so, save for the read a save itself starts. */
    syncing: syncing && !saved,
    savable,
    saved,
    sending,
    stale,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    /** What the draft still needs; a form nobody touched says nothing. */
    draftProblem: dirty ? problem : undefined,
    invalidModel: dirty && isModelInvalid(draft),
    searchText,
    repos: repos.isSuccess ? repos.data.repos : undefined,
    loadingRepos: repos.isPending || (repos.isError && repos.isFetching),
    failedRepos: repos.isError,
    retryRepos: () => void repos.refetch(),
    nameRepository,
    chooseMode,
    chooseScope,
    chooseProvider,
    followGenerator,
    editRepositories,
    editRoute,
    setSearchText,
    submit,
    cancel,
    keepTheirs: reset,
    reviewOwn,
  };
}
