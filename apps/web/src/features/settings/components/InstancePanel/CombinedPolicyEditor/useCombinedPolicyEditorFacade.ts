import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
import { DISABLED_POLICY } from "./consts";
import type { CombinedPolicyEditorProps } from ".";
import type { PolicyDraft } from "./types";

export function useCombinedPolicyEditorFacade({
  shown,
  saver,
  generator,
}: CombinedPolicyEditorProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const options = buildCombinedPolicyQueryOptions();
  const query = useQuery({ ...options, enabled: shown });
  const [state, setState] =
    useState<RowState<PolicyDraft, CombinedReading["value"]>>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const [repoId, setRepoId] = useState("");
  const displayRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const guardId = useId();
  const { edit, outcome } = state;
  const base = edit?.base ?? query.data;
  const initial: PolicyDraft = {
    ...DISABLED_POLICY,
    route: {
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
  const saved = outcome?.kind === RowOutcomeKinds.SAVED;
  useEffect(() => {
    if (saved) {
      displayRef.current?.focus();
    }
  }, [saved]);
  const stale = base?.revision !== query.data?.revision;
  const pending = repoId !== "";
  const requestsEnabled = draft.display && (draft.initial || draft.updates);
  const needsConsent =
    subscription && requestsEnabled && !draft.allowUnpricedSubscription;
  const savable =
    !needsConsent &&
    !pending &&
    parsed.success &&
    !stale &&
    !query.isError &&
    !sending;
  useUnsavedComposerText(guardId, dirty || pending);

  function change(next: PolicyDraft) {
    if (!base || sending) {
      return;
    }
    const original = base.value ?? initial;
    const reverted = JSON.stringify(next) === JSON.stringify(original);
    setState(reverted ? CLEAN_ROW : editDraft(edit, next, base));
  }

  function changeRoute(route: PolicyDraft["route"]) {
    change({
      ...draft,
      route,
      initial: false,
      updates: false,
      tariff: undefined,
      allowUnpricedSubscription: false,
    });
  }

  const editor = useCommittedRef({ draft, change });
  const changeRepositories = useCallback(
    (repositories: PolicyDraft["repositories"]) =>
      editor.current.change({ ...editor.current.draft, repositories }),
    [editor],
  );

  function cancel() {
    setRepoId("");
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
    saver.submit({
      guardId,
      opener: saveRef.current ?? undefined,
      summary: t("instance.combined.summary", { recipient }),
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
    invalidModel: dirty && !modelValid,
    change,
    dirty: dirty || pending,
    repoId,
    changeRepositories,
    setRepoId,
    savable,
    cancel,
    submit,
    saveRef,
    displayRef,
    saved: saved && !pending,
    sending,
    problem,
    unset: query.data?.value === undefined,
    failed: query.isError,
    loading: !query.data,
  };
}
