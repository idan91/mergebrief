import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExplanationModes,
  decideExplanationEffect,
  generatorRoute,
  type ExplanationMode,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { isProvider } from "@web/utils/provider-brand";
import {
  buildExplanationPolicyQueryOptions,
  buildInstanceConfigQueryOptions,
} from "../../../queries";
import { isOperatorOnlyFailure } from "../../../utils";
import { setExplanationPolicy } from "../../../writes";
import { canSaveProvider, listProviderOptions } from "../GeneratorForm/utils";
import { useKeyedProviders } from "../hooks/useKeyedProviders";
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
import { useRepositorySearch } from "./hooks/useRepositorySearch";
import type { ExplanationPolicyEditorProps } from ".";
import type { PolicyDraft, RouteDraft } from "./types";
import {
  describePolicy,
  describeRepositoryChange,
  findDraftProblem,
  findNote,
  isModelInvalid,
  isSamePolicy,
  parsePolicyDraft,
  toPolicyDraft,
  toRouteDraft,
} from "./utils";

export interface ExplanationPolicyEditorOptions extends ExplanationPolicyEditorProps {
  /** Holds the mode's options; focus lands on the chosen one. */
  readonly modeRef: RefObject<HTMLDivElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

type PolicyRow = RowState<PolicyDraft, ExplanationPolicy>;

/**
 * The explanation settings as one save. The form follows the policy read
 * until something changes, and a save names the revision its draft began
 * on. Turning explanations on, reaching more repositories or changing the
 * model loosens the setting, so that save asks for the host passphrase where
 * one is set.
 */
export function useExplanationPolicyEditorFacade({
  generator,
  generatorProviders,
  revision,
  saver,
  shown,
  refreshConfig,
  modeRef,
  saveRef,
}: ExplanationPolicyEditorOptions) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const options = buildExplanationPolicyQueryOptions();
  const query = useQuery({ ...options, enabled: shown });
  // The panel reads the config; this only watches whether its last read failed.
  const config = useQuery({
    ...buildInstanceConfigQueryOptions(),
    enabled: false,
  });
  const keyed = useKeyedProviders(shown);
  const search = useRepositorySearch(shown);
  const [state, setState] = useState<PolicyRow>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const focusesMode = useRef(false);
  // A refused save settles after a read, and the draft may have moved meanwhile.
  const committedState = useCommittedRef(state);
  const guardId = useId();

  const policyRevision = query.data?.revision;
  usePolicySync({ shown, policyRevision, configRevision: revision });
  // A failed read holds nothing: the server refuses a save whose draft began on an older value.
  const outdated = policyRevision !== undefined && policyRevision !== revision;
  const readFailed = query.isError || config.isError;
  const syncing = outdated && !readFailed;
  const read: ValueReading<ExplanationPolicy> = {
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
  const listing = draft.mode !== ExplanationModes.OFF && !draft.allRepositories;
  const searching = listing && search.text !== "";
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

  function edit(change: Partial<PolicyDraft>): void {
    setState(editDraft(liveEdit, { ...draft, ...change }, read));
  }

  function chooseMode(mode: ExplanationMode): void {
    edit({ mode });
  }

  function chooseScope(allRepositories: boolean): void {
    search.type("");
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
    if (!canSaveProvider(provider, keyed)) {
      return;
    }
    const { model } = toRouteDraft({ provider });
    editRoute({ provider, model });
  }

  /** The form follows the read again, with focus on the mode. */
  function reset(): void {
    focusesMode.current = true;
    search.type("");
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
      summary: t("instance.explanation.summary", {
        from: describePolicy(t, base.value, generator),
        to: describePolicy(t, next, generator),
      }),
      readBack: describeRepositoryChange(
        t,
        base.value,
        next,
        search.nameRepository,
      ),
      effect: decideExplanationEffect(base.value, next),
      send: (passphrase) =>
        sendMarked(() => setExplanationPolicy(next, base.revision, passphrase)),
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
            search.nameRepository,
          ),
        }
      : undefined;
  const saved = outcome?.kind === RowOutcomeKinds.SAVED && !dirty;
  // A refresh that fails leaves the form and its edits in place.
  const unread = query.isError && query.data === undefined;

  return {
    draft,
    dirty,
    failed: unread || isOperatorOnlyFailure(query.error),
    loading: query.data === undefined,
    noteKey: findNote(draft, {
      // The read a save itself starts is not worth a word beside Saved.
      syncing: syncing && !saved,
      // A form nobody touched does not say what it still needs.
      problem: dirty ? problem : undefined,
    }),
    savable,
    saved,
    sending,
    stale,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    providerOptions: listProviderOptions(generatorProviders, keyed),
    invalidModel: dirty && isModelInvalid(draft),
    search,
    chooseMode,
    chooseScope,
    chooseProvider,
    followGenerator,
    editRepositories,
    editRoute,
    submit,
    cancel,
    keepTheirs: reset,
    reviewOwn,
  };
}
