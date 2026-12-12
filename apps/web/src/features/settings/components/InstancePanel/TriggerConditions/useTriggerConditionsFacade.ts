import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiErrorCodes } from "contract";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { useCommittedRef } from "@web/hooks/useCommittedRef";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { buildTriggerConditionsQueryOptions } from "../../../queries";
import { TriggerViews, type TriggerView } from "../../../types";
import { setTriggerConditions } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import { CLEAN_ROW, VALUE_CHANGED_UNREAD } from "../value-save/consts";
import {
  RowOutcomeKinds,
  type RowState,
  type ValueEdit,
  type ValueSaveCopy,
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
import {
  EMPTY_DRAFT,
  MODE_NAME_KEYS,
  MODE_NOTE_KEYS,
  PLACEMENT_NAME_KEYS,
  PLACEMENT_ORDER,
  TRIGGER_MODE_ORDER,
  VIEW_NAME_KEYS,
  VIEW_ORDER,
} from "./consts";
import { buildChangeReadBack, buildReadBack } from "./read-back";
import { useTrial } from "./TryPull/useTrial";
import {
  findConditionFaults,
  hasFaults,
  writeStoredBlock,
} from "./stored-block";
import {
  TriggerModes,
  type ConditionPlacement,
  type ConditionValues,
  type InstanceConditionKind,
  type SavedConditions,
  type TriggerConditionsDraft,
  type TriggerMode,
} from "./types";
import {
  readServerTriggerView,
  readStoredTriggerView,
  subscribeStoredTriggerView,
  writeStoredTriggerView,
} from "./view-storage";
import {
  chooseMode,
  describeConditionsBriefly,
  editValues,
  isSameConditions,
  listConditionRows,
  parseConditionsDraft,
  placeCondition,
  readSavedConditions,
} from "./utils";

const INVALID_NOTICE = { key: "instance.triggerConditions.invalid" } as const;
const SAVE_COPY: ValueSaveCopy = {
  invalid: INVALID_NOTICE,
  refusals: { [ApiErrorCodes.TRIGGER_CONDITIONS_INVALID]: INVALID_NOTICE },
};

type ConditionsState = RowState<TriggerConditionsDraft, SavedConditions>;
type ConditionsEdit = ValueEdit<TriggerConditionsDraft, SavedConditions>;

export interface TriggerConditionsOptions {
  /** Its sub-tab is the one shown; the block is read only then. */
  readonly shown: boolean;
  /** The view the address names; it wins over the one this browser last chose. */
  readonly view: TriggerView | undefined;
  /** Puts a chosen view in the address. */
  readonly onViewChange: ((view: TriggerView) => void) | undefined;
  readonly saver: SettingSaver;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  /** Holds the mode switch, whose chosen option takes focus after a save, Cancel, Keep and Review. */
  readonly modeRef: RefObject<HTMLDivElement | null>;
}

function focusChosenMode(modeRef: RefObject<HTMLDivElement | null>): void {
  const chosen =
    modeRef.current?.querySelector<HTMLInputElement>("input:checked");
  chosen?.focus();
}

/**
 * The instance's trigger conditions as one form: the mode, the eight rows
 * and their values, saved as one block. The form follows the read until
 * something changes; the draft then keeps the revision it began on, so a
 * save refused as stale reads the block again and puts both to the
 * Operator. Faults the save would refuse are marked as they appear and keep
 * Save off. A stored block that cannot be read shows empty rows, and any
 * block saved over it replaces it. A pull request tried against the draft
 * marks each row it judged.
 */
export function useTriggerConditionsFacade({
  shown,
  view: addressView,
  onViewChange,
  saver,
  saveRef,
  modeRef,
}: TriggerConditionsOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryOptions = buildTriggerConditionsQueryOptions();
  const query = useQuery({ ...queryOptions, enabled: shown });
  const [state, setState] = useState<ConditionsState>(CLEAN_ROW);
  const [sending, setSending] = useState(false);
  const storedView = useSyncExternalStore(
    subscribeStoredTriggerView,
    readStoredTriggerView,
    readServerTriggerView,
  );
  const view = addressView ?? storedView ?? TriggerViews.LIST;
  const pendingFocus = useRef(false);
  const committedState = useCommittedRef(state);

  const read =
    query.data === undefined ? undefined : readSavedConditions(query.data);
  const liveEdit =
    read === undefined
      ? undefined
      : pickLiveEdit(state.edit, read, parseConditionsDraft, isSameConditions);
  const dirty =
    liveEdit !== undefined &&
    isDirtyEdit(liveEdit, parseConditionsDraft, isSameConditions);
  const draft = liveEdit?.draft ?? read?.value ?? EMPTY_DRAFT;
  const faults = findConditionFaults(draft);
  const trial = useTrial({ shown, draft });
  const outcome = state.outcome;
  const guardId = useId();
  useUnsavedComposerText(guardId, dirty);

  // A view the address names is kept as if chosen here, so a return without it draws the same view.
  const linkedView = shown ? addressView : undefined;
  useEffect(() => {
    if (linkedView !== undefined) {
      writeStoredTriggerView(linkedView);
    }
  }, [linkedView]);

  // The mode switch may only take focus once this render has drawn it.
  useEffect(() => {
    if (!pendingFocus.current) {
      return;
    }
    pendingFocus.current = false;
    focusChosenMode(modeRef);
  });

  function edit(next: TriggerConditionsDraft): void {
    if (read === undefined) {
      return;
    }
    setState(editDraft(liveEdit, next, read));
  }

  function choose(mode: TriggerMode): void {
    edit(chooseMode(draft, mode));
  }

  function place(
    kind: InstanceConditionKind,
    placement: ConditionPlacement,
  ): void {
    edit(placeCondition(draft, kind, placement));
  }

  function editValue(values: Partial<ConditionValues>): void {
    edit(editValues(draft, values));
  }

  function cancel(): void {
    pendingFocus.current = true;
    setState(CLEAN_ROW);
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
    const fresh = await sendMarked(() =>
      queryClient
        .fetchQuery(queryOptions)
        .then(readSavedConditions, () => undefined),
    );
    if (fresh === undefined) {
      setState((current) => markProblem(current, VALUE_CHANGED_UNREAD));
      return;
    }
    const settled = markStale(
      committedState.current,
      fresh,
      parseConditionsDraft,
      isSameConditions,
    );
    if (settled.outcome === undefined) {
      pendingFocus.current = true;
    }
    setState(settled);
  }

  function settleRefusal(error: unknown): void {
    if (isStaleRefusal(error)) {
      void settleStaleRefusal();
      return;
    }
    const notice = explainValueSaveFailure(error, SAVE_COPY);
    setState((current) => markProblem(current, notice));
  }

  function submitEdit(
    sent: ConditionsEdit,
    opener: HTMLElement | undefined,
  ): void {
    const held = sending || saver.busy;
    const savable = !hasFaults(findConditionFaults(sent.draft));
    const changed = isDirtyEdit(sent, parseConditionsDraft, isSameConditions);
    const sendable = changed && savable && !held;
    if (!sendable) {
      return;
    }
    const { base } = sent;
    const value = writeStoredBlock(sent.draft);
    setState(clearOutcome);
    saver.submit({
      guardId,
      summary: t("instance.groups.triggers"),
      readBack: buildChangeReadBack(t, base.value, sent.draft),
      effect: SaveEffects.NEITHER,
      opener,
      send: () =>
        sendMarked(() =>
          setTriggerConditions({ value, readRevision: base.revision }),
        ),
      onSaved: (answer) => {
        queryClient.setQueryData(queryOptions.queryKey, answer);
        void queryClient.invalidateQueries({ queryKey: queryOptions.queryKey });
        const settled = settleSaved(
          committedState.current,
          sent.draft,
          readSavedConditions(answer),
        );
        // Focus moves only onto a form that is done; one still being edited keeps it.
        if (settled.edit === undefined) {
          pendingFocus.current = true;
        }
        setState(settled);
      },
      onFailed: settleRefusal,
    });
  }

  function submit(): void {
    // Enter in a field is no answer to a stale refusal; its two buttons are.
    const awaitsChoice = outcome?.kind === RowOutcomeKinds.STALE;
    if (liveEdit === undefined || awaitsChoice) {
      return;
    }
    submitEdit(liveEdit, saveRef.current ?? undefined);
  }

  function keepTheirs(): void {
    if (outcome?.kind !== RowOutcomeKinds.STALE) {
      return;
    }
    pendingFocus.current = true;
    setState(CLEAN_ROW);
  }

  function reviewOwn(): void {
    pendingFocus.current = true;
    setState(clearOutcome);
  }

  const modeOptions = TRIGGER_MODE_ORDER.map((mode) => ({
    value: mode,
    label: t(MODE_NAME_KEYS[mode]),
  }));
  function chooseView(chosen: TriggerView): void {
    writeStoredTriggerView(chosen);
    onViewChange?.(chosen);
  }

  const viewOptions = VIEW_ORDER.map((option) => ({
    value: option,
    label: t(VIEW_NAME_KEYS[option]),
  }));
  const placementOptions = PLACEMENT_ORDER.map((placement) => ({
    value: placement,
    label: t(PLACEMENT_NAME_KEYS[placement]),
  }));
  const modeNote =
    draft.mode === TriggerModes.CONDITIONS
      ? undefined
      : t(MODE_NOTE_KEYS[draft.mode]);

  const stale =
    outcome?.kind === RowOutcomeKinds.STALE
      ? {
          theirs: describeConditionsBriefly(t, outcome.theirs),
          mine: describeConditionsBriefly(t, draft),
        }
      : undefined;

  const unread = query.data === undefined;
  const unreadable = read !== undefined && read.value === undefined;

  return {
    loading: unread && !query.isError,
    failed: unread && query.isError,
    retrying: query.isFetching,
    retry: () => {
      void query.refetch();
    },
    /** The stored block cannot be read, so every push is held until a block is saved over it. */
    unreadable,
    draft,
    modeOptions,
    /** The list or the flow: two drawings of one draft. The address names one and this browser keeps it; without it the browser's last choice stands. */
    view,
    viewOptions,
    chooseView,
    placementOptions,
    /** What Every push or Only on Generate does, while one of them is chosen. */
    modeNote,
    readBack: buildReadBack(t, draft),
    rows: listConditionRows(t, draft, dirty ? faults : undefined, trial.marks),
    /** Faults show once the draft moves, so a page that just opened is never marked. */
    faults: dirty ? faults : undefined,
    dirty,
    savable: !hasFaults(faults),
    saved: outcome?.kind === RowOutcomeKinds.SAVED,
    sending,
    busy: saver.busy,
    problem:
      outcome?.kind === RowOutcomeKinds.PROBLEM ? outcome.notice : undefined,
    stale,
    /** Try a pull request, whose marks the rows already carry. */
    trial,
    choose,
    place,
    editValue,
    submit,
    cancel,
    keepTheirs,
    reviewOwn,
  };
}
