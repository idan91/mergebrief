import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
  const draft = edit?.draft ?? query.data?.value ?? DISABLED_POLICY;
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
  const savable =
    !pending && parsed.success && !stale && !query.isError && !sending;
  useUnsavedComposerText(guardId, dirty || pending);

  const change = useCallback(
    (next: PolicyDraft) => {
      if (!base || sending) {
        return;
      }
      const valid = combinedPolicySchema.safeParse(next);
      const original = base.value ?? DISABLED_POLICY;
      const reverted =
        valid.success &&
        JSON.stringify(valid.data) === JSON.stringify(original);
      setState(reverted ? CLEAN_ROW : editDraft(edit, next, base));
    },
    [base, sending, edit],
  );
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
    saver.submit({
      guardId,
      opener: saveRef.current ?? undefined,
      summary: t("instance.combined.summary"),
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
  if (!parsed.success) {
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
