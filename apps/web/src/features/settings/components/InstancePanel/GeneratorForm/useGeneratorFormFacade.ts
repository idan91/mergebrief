import { useQuery } from "@tanstack/react-query";
import { decideGeneratorEffect } from "contract";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects, type Effort, type Provider } from "types";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { UnknownValue } from "@web/utils/open-enum/types";
import { buildConnectionsQueryOptions } from "../../../queries";
import { setGenerator } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { EFFORT_CHOICES, GENERATOR_COPY, PROVIDER_BRANDS } from "./consts";
import type { StoredChoice } from "./types";
import {
  buildGeneratorCodec,
  canSaveProvider,
  describeChoice,
  isModelRefused,
  isProvider,
  labelEffort,
  listKeyedProviders,
  listProviderOptions,
  readEffectiveEffort,
} from "./utils";

export interface GeneratorFormOptions {
  readonly saved: ValueReading<StoredChoice>;
  readonly providers: readonly (Provider | UnknownValue)[];
  readonly shown: boolean;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly providerRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/** A save over a row that cannot be read is treated as loosening, so the passphrase is asked for where one is set. */
function decideChoiceEffect(from: StoredChoice, to: StoredChoice) {
  if (from === undefined || to === undefined) {
    return SaveEffects.LOOSENING;
  }
  return decideGeneratorEffect(from, to);
}

/**
 * The provider, model and effort as one form an Operator saves at once. An
 * API provider with no key in use cannot be saved, so it is offered as
 * unavailable; while the keys are unread, the server alone refuses it. A
 * changed provider or model loosens the guard, so its save asks for the host
 * passphrase where one is set; an effort alone does not. Focus lands on the
 * provider after a save, Cancel, Keep and Review.
 */
export function useGeneratorFormFacade({
  saved,
  providers,
  shown,
  saver,
  refreshConfig,
  providerRef,
  saveRef,
}: GeneratorFormOptions) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const connections = useQuery({
    ...buildConnectionsQueryOptions(),
    enabled: shown,
  });
  const keyed =
    connections.data === undefined
      ? undefined
      : listKeyedProviders(connections.data);
  const canSave = (provider: Provider): boolean =>
    canSaveProvider(provider, keyed);

  const row = useValueSave({
    read: saved,
    codec: buildGeneratorCodec(canSave),
    saver,
    copy: GENERATOR_COPY,
    refreshConfig,
    summarise: (from, to) =>
      from === undefined
        ? t("instance.generator.summaryOverUnreadable", {
            to: describeChoice(t, to),
          })
        : t("instance.generator.summary", {
            from: describeChoice(t, from),
            to: describeChoice(t, to),
          }),
    decideEffect: decideChoiceEffect,
    send: async (value, readRevision, passphrase) => {
      if (value === undefined) {
        throw new Error("a generator save parsed to no choice");
      }
      const answer = await setGenerator({ value, readRevision }, passphrase);
      return { value, revision: answer.revision };
    },
    focusControl: () => {
      providerRef.current?.focus();
    },
  });
  const { draft } = row;
  const { provider } = draft;
  const brand = provider === undefined ? undefined : PROVIDER_BRANDS[provider];

  function chooseProvider(value: string): void {
    if (!isProvider(value) || !canSave(value)) {
      return;
    }
    // A model typed before any provider was picked stays; another provider's model does not.
    const keepsModel = draft.provider === undefined || value === draft.provider;
    const model = keepsModel ? draft.model : "";
    row.edit({ provider: value, model, effort: draft.effort });
  }

  function editModel(model: string): void {
    row.edit({ ...draft, model });
  }

  function chooseEffort(effort: Effort): void {
    row.edit({ ...draft, effort });
  }

  function submit(): void {
    row.save(saveRef.current ?? undefined);
  }

  const model = draft.model.trim();
  const modelRefused =
    row.dirty && provider !== undefined && isModelRefused(provider, model);
  let draftProblem: string | undefined;
  if (provider === undefined || brand === undefined) {
    draftProblem = undefined;
  } else if (!canSave(provider)) {
    draftProblem = t("instance.generator.noKeyDetail", { name: brand.name });
  } else if (modelRefused && model === "") {
    draftProblem = t("instance.generator.modelRequired", { name: brand.name });
  } else if (modelRefused) {
    draftProblem = t("pulls.briefError.generator-model-invalid");
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeChoice(t, row.stale.theirs),
          mine: describeChoice(t, row.stale.mine),
        };

  const effortOptions = EFFORT_CHOICES.map((effort) => ({
    value: effort,
    label: labelEffort(t, effort),
  }));

  return {
    draft,
    brand,
    mobile,
    /** The stored row cannot be read: nothing is chosen until the Operator picks again. */
    unreadable: saved.value === undefined,
    /** No saved effort shows as the one it runs as. */
    effort: readEffectiveEffort(draft.effort),
    effortOptions,
    providerOptions: listProviderOptions(providers, keyed),
    draftProblem,
    dirty: row.dirty,
    invalid: row.invalid,
    saved: row.saved,
    sending: row.sending,
    problem: row.problem,
    stale,
    chooseProvider,
    editModel,
    chooseEffort,
    submit,
    cancel: row.cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
