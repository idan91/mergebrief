import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  generatorRoute,
  isSubscriptionProvider,
  combinedPolicySchema,
  decideCombinedEffect,
} from "brief-core/combined-policy";
import {
  useCallback,
  useMemo,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { describeChoice, readEffectiveEffort } from "../GeneratorForm/utils";
import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import {
  buildCombinedPolicyQueryOptions,
  buildInstanceConfigQueryOptions,
  buildReposQueryOptions,
} from "../../../queries";
import type { CombinedReading } from "../../../types";
import { setCombinedPolicy } from "../../../writes";
import { CLEAN_ROW } from "../value-save/consts";
import { RowOutcomeKinds, type RowState } from "../value-save/types";
import {
  editDraft,
  markProblem,
  markSaved,
  explainValueSaveFailure,
  isStaleRefusal,
  clearOutcome,
} from "../value-save/utils";
import { restoreHiddenLimits } from "./utils";
import { DISABLED_POLICY } from "./consts";
import type { CombinedPolicyEditorProps } from ".";
import type { PolicyDraft } from "./types";

export function useCombinedPolicyEditorFacade({
  shown,
  saver,
  generator,
  revision,
}: CombinedPolicyEditorProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const options = buildCombinedPolicyQueryOptions();
  const query = useQuery({ ...options, enabled: shown });
  const repos = useQuery({ ...buildReposQueryOptions(), enabled: shown });
  const [state, setState] =
    useState<RowState<PolicyDraft, CombinedReading["value"]>>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const [searchText, setSearchText] = useState("");
  const displayRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const guardId = useId();
  const { edit, outcome } = state;
  const base = edit?.base ?? query.data;
  const inherited = generatorRoute(generator);
  const initial: PolicyDraft = {
    ...DISABLED_POLICY,
    useGenerator: true,
    route: inherited ?? {
      provider: generator?.provider,
      model: generator?.model ?? "",
      effort: readEffectiveEffort(generator?.effort),
    },
  };
  const draft = edit?.draft ?? query.data?.value ?? initial;
  const { provider, model } = draft.route;
  const subscription =
    provider !== undefined && isSubscriptionProvider(provider);
  const modelValid =
    combinedPolicySchema.shape.route.shape.model.safeParse(model).success;
  const parsed = useMemo(() => combinedPolicySchema.safeParse(draft), [draft]);
  const dirty = edit !== undefined;
  const policyRevision = query.data?.revision;
  const unsynced = policyRevision !== undefined && policyRevision !== revision;
  const saved = outcome?.kind === RowOutcomeKinds.SAVED && !unsynced;
  useEffect(() => {
    if (saved) {
      displayRef.current?.focus();
    }
  }, [saved]);
  useEffect(() => {
    if (!shown || policyRevision === undefined || policyRevision === revision) {
      return;
    }
    const policyBehind = BigInt(policyRevision) < BigInt(revision);
    const target = policyBehind ? revision : policyRevision;
    const { queryKey } = policyBehind
      ? buildCombinedPolicyQueryOptions()
      : buildInstanceConfigQueryOptions();
    const filters = { queryKey, exact: true };
    const previous = client.getQueryState(queryKey);
    const pendingRead = previous?.fetchStatus === "fetching";
    let active = true;
    async function sync() {
      await client.refetchQueries(filters, { cancelRefetch: false });
      if (!active || !pendingRead) {
        return;
      }
      // Failed and cancelled reads can leave the old data in the cache.
      const result = client.getQueryState(queryKey);
      if (
        result?.status !== "success" ||
        result.dataUpdateCount === previous?.dataUpdateCount
      ) {
        return;
      }
      if (result.data && BigInt(result.data.revision) < BigInt(target)) {
        await client.refetchQueries(filters, { cancelRefetch: false });
      }
    }
    void sync();
    return () => {
      active = false;
    };
  }, [shown, client, policyRevision, revision]);
  const stale = base?.revision !== policyRevision || unsynced;
  const pending = searchText !== "";
  const requestsEnabled = draft.display && (draft.initial || draft.updates);
  const needsConsent =
    subscription && requestsEnabled && !draft.allowUnpricedSubscription;
  const savable =
    (!draft.useGenerator || inherited !== undefined) &&
    !needsConsent &&
    !pending &&
    parsed.success &&
    !stale &&
    !query.isError &&
    !sending;
  useUnsavedComposerText(guardId, dirty || pending);

  function change(input: PolicyDraft) {
    if (!base || sending || unsynced) {
      return;
    }
    const original = base.value ?? initial;
    const next = restoreHiddenLimits(input, original);
    const reverted = JSON.stringify(next) === JSON.stringify(original);
    setState(reverted ? CLEAN_ROW : editDraft(edit, next, base));
  }

  function changeBudget(useSharedBudget: boolean) {
    // Undoing a switch must preserve the older subscription cost check.
    if (
      !useSharedBudget &&
      base?.value &&
      base.value.useSharedBudget === undefined
    ) {
      const { useSharedBudget: _mode, ...originalMode } = draft;
      change(originalMode);
      return;
    }
    change({ ...draft, useSharedBudget });
  }

  function changeScope(allRepositories: boolean) {
    if (!allRepositories && base?.value?.allRepositories === undefined) {
      const { allRepositories: _scope, ...listed } = draft;
      change(listed);
      return;
    }
    change({ ...draft, allRepositories });
  }

  function followGenerator(checked: boolean) {
    const route = checked ? initial.route : draft.route;
    const same =
      route.provider === draft.route.provider &&
      route.model === draft.route.model &&
      route.effort === draft.route.effort;
    if (same) {
      change({ ...draft, useGenerator: checked });
      return;
    }
    changeRoute(route, checked);
  }

  function changeRoute(
    route: PolicyDraft["route"],
    useGenerator = draft.useGenerator,
  ) {
    const next: PolicyDraft = {
      ...draft,
      route,
      initial: false,
      updates: false,
      tariff: undefined,
      allowUnpricedSubscription: false,
    };
    if (useGenerator !== undefined) {
      next.useGenerator = useGenerator;
    }
    change(next);
  }

  const editor = useCommittedRef({ draft, change });
  const changeRepositories = useCallback(
    (repositories: PolicyDraft["repositories"]) =>
      editor.current.change({ ...editor.current.draft, repositories }),
    [editor],
  );

  function cancel() {
    setSearchText("");
    setState(CLEAN_ROW);
    displayRef.current?.focus();
  }

  function submit() {
    const blocked = !dirty || !savable || saver.busy;
    if (blocked || !base || !parsed.success) {
      return;
    }
    const value = parsed.data;
    setState(clearOutcome);
    const recipient = describeChoice(t, value.route);
    const summary = value.allRepositories
      ? t("instance.combined.summaryAll", { recipient })
      : t("instance.combined.summary", { recipient });
    saver.submit({
      guardId,
      opener: saveRef.current ?? undefined,
      summary,
      effect: decideCombinedEffect(base.value, value),
      send: async (passphrase) => {
        setSending(true);
        try {
          return await setCombinedPolicy(value, base.revision, passphrase);
        } finally {
          setSending(false);
        }
      },
      onSaved: (answer) => {
        void client.cancelQueries({ queryKey: options.queryKey });
        client.setQueryData(options.queryKey, answer);
        void client.invalidateQueries({
          queryKey: buildInstanceConfigQueryOptions().queryKey,
        });
        setState(markSaved());
      },
      onFailed: (error) => {
        if (isStaleRefusal(error)) {
          setState((current) =>
            markProblem(current, {
              key: "pulls.briefError.setting-changed-since-read",
            }),
          );
          void query.refetch();
          return;
        }
        const notice = explainValueSaveFailure(error, {
          invalid: { key: "instance.combined.invalid" },
          passphraseLocked: {
            key: "pulls.briefError.settings-passphrase-locked",
          },
        });
        setState((current) => markProblem(current, notice));
      },
    });
  }
  let problem =
    outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice.key : undefined;
  if (needsConsent) {
    problem = "instance.combined.needsConsent";
  }
  if (dirty && !parsed.success) {
    problem = "instance.combined.invalid";
  }
  if (pending) {
    problem = "instance.combined.pending";
  }
  if (stale) {
    problem = "instance.combined.changed";
  }
  return {
    draft,
    subscription,
    api: provider !== undefined && !subscription,
    changeRoute,
    changeBudget,
    changeScope,
    followGenerator,
    hasGenerator: inherited !== undefined,
    invalidModel: !draft.useGenerator && dirty && !modelValid,
    change,
    dirty: dirty || pending,
    searchText,
    repos: repos.isSuccess ? repos.data.repos : undefined,
    loadingRepos: repos.isPending || (repos.isError && repos.isFetching),
    failedRepos: repos.isError,
    retryRepos: repos.refetch,
    changeRepositories,
    setSearchText,
    savable,
    cancel,
    submit,
    saveRef,
    displayRef,
    saved: saved && !pending,
    sending,
    problem: unsynced ? undefined : problem,
    syncing: unsynced,
    unset: query.data?.value === undefined,
    failed: query.isError,
    loading: !query.data,
  };
}
