import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { GeneratorFields } from "../../GeneratorFields";
import { FieldColumn } from "../../GeneratorForm/FieldColumn";
import { ModelInput } from "../../GeneratorForm/ModelInput";
import type { ProviderOption, StoredChoice } from "../../GeneratorForm/types";
import type { RouteDraft } from "../types";
import { describeModel, needsCustomAddress } from "../utils";
import styles from "./ModelChoice.module.scss";

export interface ModelChoiceProps {
  /** The brief generator, which the sentence names. */
  generator: StoredChoice;
  /** The custom address briefs reach their provider at, when the host sets one. */
  providerAddress: string | undefined;
  followsGenerator: boolean;
  /** The route the fields hold while explanations have their own. */
  route: RouteDraft;
  providerOptions: readonly ProviderOption[];
  invalidModel: boolean;
  onFollow: (followsGenerator: boolean) => void;
  onProvider: (provider: string) => void;
  onEdit: (change: Partial<RouteDraft>) => void;
}

/** Which model writes explanations: the brief model in a sentence, or another one in fields. */
export function ModelChoice({
  generator,
  providerAddress,
  followsGenerator,
  route,
  providerOptions,
  invalidModel,
  onFollow,
  onProvider,
  onEdit,
}: ModelChoiceProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const sentenceId = useId();
  const modelId = useId();
  const modelLabelId = useId();
  const modelHintId = useId();
  const switchLabel = followsGenerator
    ? t("instance.explanation.model.choose")
    : t("instance.explanation.model.follow");
  const provider = followsGenerator ? generator?.provider : route.provider;
  const unreachable =
    provider === generator?.provider &&
    needsCustomAddress(provider, providerAddress);

  return (
    <div aria-labelledby={labelId} className={styles["model"]} role="group">
      <div className={styles["line"]}>
        <div className={styles["copy"]}>
          <p className={styles["label"]} id={labelId}>
            {t("instance.explanation.model.label")}
          </p>
          <p className={styles["hint"]} id={sentenceId}>
            {describeModel(t, followsGenerator, generator)}
          </p>
        </div>
        <Button
          aria-describedby={sentenceId}
          className={styles["switch"]}
          size={ButtonSizes.SM}
          onClick={() => onFollow(!followsGenerator)}
        >
          {switchLabel}
        </Button>
      </div>
      {unreachable ? (
        <p className={styles["hint"]} role="status">
          {t("instance.explanation.model.customAddress")}
        </p>
      ) : null}
      {followsGenerator ? null : (
        <GeneratorFields
          effort={route.effort}
          provider={route.provider}
          providerOptions={providerOptions}
          onEffort={(effort) => onEdit({ effort })}
          onProvider={onProvider}
        >
          <FieldColumn
            controlId={modelId}
            label={t("instance.key.model")}
            labelId={modelLabelId}
            note={
              invalidModel ? (
                <p className={styles["hint"]} id={modelHintId}>
                  {t("instance.explanation.model.hint")}
                </p>
              ) : undefined
            }
          >
            <ModelInput
              describedBy={invalidModel ? modelHintId : undefined}
              id={modelId}
              invalid={invalidModel}
              required
              value={route.model}
              onChange={(model) => onEdit({ model })}
            />
          </FieldColumn>
        </GeneratorFields>
      )}
    </div>
  );
}
