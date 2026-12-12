import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ProviderModelsBounds } from "contract";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ConnectionType } from "types";

import type { FetchDropdownSearchPage } from "@web/components/Dropdown/types";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import {
  buildModelListedFilter,
  buildModelListedQueryOptions,
  buildModelListStateQueryOptions,
  buildModelSearchKey,
  listProviderModels,
} from "../../../../queries";
import { refreshProviderModels } from "../../../../writes";
import type { ProviderModelEntry } from "../../../../types";
import type { ListNotice } from "../../allowed-lists/types";
import {
  ModelFieldKinds,
  RefreshPhases,
  type ModelFieldKind,
  type ModelListTime,
  type RefreshPhase,
} from "../types";
import {
  describeRefreshedAt,
  describeTypedHint,
  explainRefreshFailure,
  readCursorOffset,
  toModelSearchPage,
  waitForRefresh,
} from "../utils";

export interface ModelPickerOptions {
  readonly type: ConnectionType;
  /** The provider's brand name. */
  readonly name: string;
  /** The model the form holds. */
  readonly value: string;
  /** The provider needs a model; a typed field says so. */
  readonly required: boolean;
  /** The Generation sub-tab is the one shown; the list is read only then. */
  readonly shown: boolean;
}

interface RefreshState {
  readonly phase: RefreshPhase;
  readonly notice?: ListNotice | undefined;
}

const IDLE: RefreshState = { phase: RefreshPhases.IDLE };

/**
 * One API provider's model list: a search over the rows the worker stored,
 * or a typed id while it stored none. A Refresh asks the worker to read the
 * list again; once accepted, the page reads the list's time, less often the
 * longer it waits, and resets the search's pages when the time moves. A
 * list that leads with current models groups them under their own heading.
 */
export function useModelPickerFacade({
  type,
  name,
  value,
  required,
  shown,
}: ModelPickerOptions) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const mobile = useMobileViewport();
  const stateOptions = buildModelListStateQueryOptions(type);
  const state = useQuery({ ...stateOptions, enabled: shown });
  const sourceKey = buildModelSearchKey(type);
  const [refresh, setRefresh] = useState<RefreshState>(IDLE);
  const waiting = useRef<AbortController | undefined>(undefined);

  // A wait outlives no field: a provider change or a closed tab ends it.
  useEffect(
    () => () => {
      waiting.current?.abort();
    },
    [],
  );

  let kind: ModelFieldKind = ModelFieldKinds.LOADING;
  if (state.data !== undefined) {
    kind = state.data.hasList ? ModelFieldKinds.LIST : ModelFieldKinds.TYPED;
  } else if (state.isError) {
    kind = ModelFieldKinds.TYPED;
  }
  const model = value.trim();
  const searchable =
    model !== "" && model.length <= ProviderModelsBounds.TEXT_MAX_LENGTH;
  const listed = useQuery({
    ...buildModelListedQueryOptions(type, model),
    enabled: shown && searchable && kind === ModelFieldKinds.LIST,
  });
  // The server refuses a save whose model is off a stored list, so the field
  // says so before the round trip. No answer yet reads as listed.
  const unlisted = kind === ModelFieldKinds.LIST && listed.data === false;
  const leads = state.data?.items[0]?.isLead === true;
  const getGroup = leads
    ? (row: ProviderModelEntry): string =>
        row.isLead
          ? t("instance.generator.groups.lead")
          : t("instance.generator.groups.rest")
    : undefined;

  const fetchPage: FetchDropdownSearchPage<ProviderModelEntry> = async ({
    text,
    cursor,
    signal,
  }) => {
    const offset = readCursorOffset(cursor);
    const limit = ProviderModelsBounds.LIMIT_DEFAULT;
    const page = await listProviderModels(type, {
      text,
      offset,
      limit,
      signal,
    });
    return toModelSearchPage(page);
  };

  async function readTime(): Promise<string | null> {
    const page = await queryClient.fetchQuery({
      ...stateOptions,
      staleTime: 0,
    });
    return page.refreshedAt;
  }

  /** The list's time before the ask: the one read, else read now; absent when that read fails, so the wait takes its own first read as the start. */
  async function readTimeBefore(): Promise<ModelListTime | undefined> {
    if (state.data !== undefined) {
      return { refreshedAt: state.data.refreshedAt };
    }
    try {
      return { refreshedAt: await readTime() };
    } catch {
      return undefined;
    }
  }

  async function startRefresh(): Promise<void> {
    // Held from before the ask: a field gone while the ask is out starts no wait.
    const controller = new AbortController();
    waiting.current = controller;
    const { signal } = controller;
    setRefresh({ phase: RefreshPhases.ASKING });
    const before = await readTimeBefore();
    // A field gone while its time is read sends no ask for the provider it showed.
    if (signal.aborted) {
      return;
    }
    try {
      await refreshProviderModels(type);
    } catch (error) {
      setRefresh({
        phase: RefreshPhases.REFUSED,
        notice: explainRefreshFailure(error),
      });
      return;
    }
    if (signal.aborted) {
      return;
    }
    setRefresh({ phase: RefreshPhases.WAITING });
    const landed = await waitForRefresh({ before, readTime, signal });
    if (signal.aborted) {
      return;
    }
    if (landed) {
      await queryClient.resetQueries({ queryKey: sourceKey });
      void queryClient.invalidateQueries(buildModelListedFilter(type));
    }
    setRefresh({ phase: landed ? RefreshPhases.LANDED : RefreshPhases.SLOW });
  }

  const busy =
    refresh.phase === RefreshPhases.ASKING ||
    refresh.phase === RefreshPhases.WAITING;

  function requestRefresh(): void {
    if (busy) {
      return;
    }
    void startRefresh();
  }

  const unlistedNote = t("pulls.briefError.model-not-listed");
  const saysUnlisted =
    unlisted &&
    (refresh.phase === RefreshPhases.IDLE ||
      refresh.phase === RefreshPhases.LANDED);
  const restingNote =
    kind === ModelFieldKinds.TYPED
      ? describeTypedHint(t, state.data !== undefined, required, name)
      : describeRefreshedAt(t, state.data?.refreshedAt ?? null, i18n.language);
  const notes: Record<RefreshPhase, string> = {
    [RefreshPhases.IDLE]: unlisted ? unlistedNote : restingNote,
    [RefreshPhases.ASKING]: t("instance.generator.refreshWaiting", { name }),
    [RefreshPhases.WAITING]: t("instance.generator.refreshWaiting", { name }),
    [RefreshPhases.LANDED]: unlisted
      ? `${t("instance.generator.refreshLanded")} ${unlistedNote}`
      : t("instance.generator.refreshLanded"),
    [RefreshPhases.SLOW]: t("instance.generator.refreshSlow", { name }),
    [RefreshPhases.REFUSED]:
      refresh.notice === undefined
        ? ""
        : t(refresh.notice.key, refresh.notice.values),
  };

  return {
    kind,
    mobile,
    sourceKey,
    fetchPage,
    getGroup,
    /** The field has nothing to say while its list is loading. */
    noteShown:
      kind !== ModelFieldKinds.LOADING || refresh.phase !== RefreshPhases.IDLE,
    note: notes[refresh.phase],
    /** The note says something the Operator must act on: a refused Refresh, or a model off the list. */
    problem: refresh.phase === RefreshPhases.REFUSED || saysUnlisted,
    refreshing: busy,
    requestRefresh,
  };
}
