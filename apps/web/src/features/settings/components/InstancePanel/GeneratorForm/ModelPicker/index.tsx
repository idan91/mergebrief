import { ProviderModelsBounds } from "contract";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ConnectionType } from "types";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Dropdown } from "@web/components/Dropdown";
import type { DropdownSearchRowProps } from "@web/components/Dropdown/types";
import { LinkButton } from "@web/components/LinkButton";
import { Skeleton } from "@web/components/Skeleton";
import type { ProviderModelEntry } from "../../../../types";
import { FieldColumn } from "../FieldColumn";
import { ModelInput } from "../ModelInput";
import { ModelFieldKinds } from "../types";
import { useModelPickerFacade } from "./useModelPickerFacade";
import styles from "./ModelPicker.module.scss";

export interface ModelPickerProps {
  type: ConnectionType;
  /** The provider's brand name. */
  name: string;
  value: string;
  /** The provider needs a model; empty breaks its rule. */
  required: boolean;
  invalid: boolean;
  /** The form's line that says what the draft breaks, when it says something. */
  problemId: string | undefined;
  shown: boolean;
  onChange: (model: string) => void;
}

function readModelId(row: ProviderModelEntry): string {
  return row.id;
}

/** A model row: the provider's name for it where it gives one, then its id. */
function ModelRowLabel({ row }: DropdownSearchRowProps<ProviderModelEntry>) {
  return (
    <span className={styles["row"]}>
      <span className={styles["name"]}>{row.displayName ?? row.id}</span>
      {row.displayName === undefined ? null : (
        <span className={styles["id"]}>{row.id}</span>
      )}
    </span>
  );
}

/** An API provider's model: picked from its stored list, or typed while it has none, with the list's Refresh beside it. */
export function ModelPicker({
  type,
  name,
  value,
  required,
  invalid,
  problemId,
  shown,
  onChange,
}: ModelPickerProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const controlId = useId();
  const noteId = useId();
  const picker = useModelPickerFacade({ type, name, value, required, shown });
  const label = t("instance.key.model");
  const describedBy = [noteId, problemId].filter(Boolean).join(" ");
  const placeholder = required
    ? t("instance.generator.modelPick")
    : t("instance.generator.modelDefault");
  const chosen = value === "" ? undefined : value;
  const search = (
    <Dropdown.Search
      fetchPage={picker.fetchPage}
      getGroup={picker.getGroup}
      getValue={readModelId}
      label={t("instance.generator.modelSearch")}
      Label={ModelRowLabel}
      maxLength={ProviderModelsBounds.TEXT_MAX_LENGTH}
      placeholder={t("instance.generator.modelSearch")}
      sourceKey={picker.sourceKey}
    />
  );
  const content = picker.mobile ? (
    <Dropdown.Content label={label} sheet>
      {search}
    </Dropdown.Content>
  ) : (
    <Dropdown.Content label={label}>{search}</Dropdown.Content>
  );

  // A hidden sub-tab reads nothing, so it has nothing loading to show.
  let control: ReactNode = shown ? (
    <Skeleton label={t("instance.generator.modelLoading")}>
      <Skeleton.Rectangle className={styles["shape"]} />
    </Skeleton>
  ) : null;
  if (picker.kind === ModelFieldKinds.TYPED) {
    control = (
      <ModelInput
        describedBy={describedBy}
        id={controlId}
        invalid={invalid}
        required={required}
        value={value}
        onChange={onChange}
      />
    );
  }
  if (picker.kind === ModelFieldKinds.LIST) {
    control = (
      <Dropdown value={chosen} onValueChange={onChange}>
        <Dropdown.FieldTrigger
          describedBy={describedBy}
          id={controlId}
          labelId={labelId}
          placeholder={placeholder}
        >
          {chosen}
        </Dropdown.FieldTrigger>
        {content}
      </Dropdown>
    );
  }

  const refresh = (
    <Button
      aria-label={t("instance.generator.refreshLabel", { name })}
      className={styles["refresh"]}
      loading={picker.refreshing}
      size={ButtonSizes.SM}
      variant={ButtonVariants.SECONDARY}
      onClick={picker.requestRefresh}
    >
      {t("instance.generator.refresh")}
    </Button>
  );
  const clearable =
    !required && chosen !== undefined && picker.kind === ModelFieldKinds.LIST;
  const note = (
    <div className={styles["notes"]}>
      <p
        aria-live="polite"
        className={styles["note"]}
        data-tone={picker.problem ? "problem" : undefined}
        id={noteId}
        role="status"
      >
        {picker.noteShown ? picker.note : null}
      </p>
      {clearable ? (
        <LinkButton
          className={styles["useDefault"]}
          onClick={() => {
            onChange("");
          }}
        >
          {t("instance.generator.modelUseDefault")}
        </LinkButton>
      ) : null}
    </div>
  );

  return (
    <FieldColumn
      action={refresh}
      controlId={controlId}
      label={label}
      labelId={labelId}
      note={note}
    >
      {control}
    </FieldColumn>
  );
}
