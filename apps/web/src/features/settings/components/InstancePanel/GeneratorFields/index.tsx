import { useId, type Ref, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Effort, Provider } from "types/generator-config";
import { Dropdown } from "@web/components/Dropdown";
import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { PROVIDER_BRANDS } from "@web/utils/provider-brand";
import { FieldColumn } from "../GeneratorForm/FieldColumn";
import { EFFORT_CHOICES } from "../GeneratorForm/consts";
import type { ProviderOption } from "../GeneratorForm/types";
import { labelEffort } from "../GeneratorForm/utils";
import { ProviderMark } from "../ProviderMark";
import { ProviderMarkSizes } from "../ProviderMark/types";
import styles from "./GeneratorFields.module.scss";

export interface GeneratorFieldsProps {
  provider: Provider | undefined;
  providerRef?: Ref<HTMLButtonElement>;
  problemId?: string | undefined;
  effort: Effort;
  providerOptions: readonly ProviderOption[];
  onProvider: (value: string) => void;
  onEffort: (value: Effort) => void;
  children: ReactNode;
}

export function GeneratorFields({
  provider: selectedProvider,
  providerRef,
  problemId,
  effort: selectedEffort,
  providerOptions,
  onProvider,
  onEffort,
  children,
}: GeneratorFieldsProps) {
  const { t } = useTranslation();
  const providerLabelId = useId();
  const providerId = useId();
  const providerLabel = t("instance.key.provider");
  const brand =
    selectedProvider === undefined
      ? undefined
      : PROVIDER_BRANDS[selectedProvider];
  const mobile = useMobileViewport();
  const effortOptions = EFFORT_CHOICES.map((effort) => ({
    value: effort,
    label: labelEffort(t, effort),
  }));

  const options = providerOptions.map(({ provider, unavailableKey }) => (
    <Dropdown.Item
      key={provider}
      disabled={unavailableKey !== undefined}
      glyph={
        <ProviderMark
          name={PROVIDER_BRANDS[provider].mark}
          size={ProviderMarkSizes.INLINE}
        />
      }
      value={provider}
    >
      <span className={styles["option"]}>
        <span>{PROVIDER_BRANDS[provider].name}</span>
        {unavailableKey === undefined ? null : (
          <span className={styles["reason"]}>{t(unavailableKey)}</span>
        )}
      </span>
    </Dropdown.Item>
  ));
  const providerContent = mobile ? (
    <Dropdown.Content label={providerLabel} sheet>
      {options}
    </Dropdown.Content>
  ) : (
    <Dropdown.Content label={providerLabel}>{options}</Dropdown.Content>
  );

  return (
    <div className={styles["fields"]}>
      <FieldColumn
        controlId={providerId}
        label={providerLabel}
        labelId={providerLabelId}
      >
        <Dropdown value={selectedProvider} onValueChange={onProvider}>
          <Dropdown.FieldTrigger
            describedBy={problemId}
            glyph={
              brand === undefined ? undefined : (
                <ProviderMark
                  name={brand.mark}
                  size={ProviderMarkSizes.INLINE}
                />
              )
            }
            id={providerId}
            labelId={providerLabelId}
            placeholder={t("instance.generator.providerPlaceholder")}
            ref={providerRef ?? null}
          >
            {brand?.name}
          </Dropdown.FieldTrigger>
          {providerContent}
        </Dropdown>
      </FieldColumn>
      {children}
      <SegmentedControl
        className={styles["effort"]}
        density={SegmentedDensities.FIELD}
        legend={t("instance.key.effort")}
        name="generator-effort"
        options={effortOptions}
        showLegend
        value={selectedEffort}
        onChange={onEffort}
      />
    </div>
  );
}
