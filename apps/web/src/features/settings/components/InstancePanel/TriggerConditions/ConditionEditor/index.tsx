import { TriggerConditionKinds } from "types";
import { useTranslation } from "react-i18next";

import { NAME_LIST_FIELD_KEYS } from "../consts";
import type { ConditionValues, InstanceConditionKind } from "../types";
import { BotsEditor } from "./BotsEditor";
import { CiEditor } from "./CiEditor";
import { NameListField } from "./NameListField";
import { SizeEditor } from "./SizeEditor";

export interface ConditionEditorProps {
  kind: InstanceConditionKind;
  values: ConditionValues;
  onEdit: (values: Partial<ConditionValues>) => void;
}

/** The value editor a row opens from its Edit button; a row that takes no value has none. */
export function ConditionEditor({
  kind,
  values,
  onEdit,
}: ConditionEditorProps) {
  const { t } = useTranslation();

  switch (kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return null;
    case TriggerConditionKinds.CI:
      return (
        <CiEditor
          ci={values.ci}
          onChange={(ci) => {
            onEdit({ ci });
          }}
        />
      );
    case TriggerConditionKinds.BOTS:
      return (
        <BotsEditor
          bots={values.bots}
          onChange={(bots) => {
            onEdit({ bots });
          }}
        />
      );
    case TriggerConditionKinds.SIZE:
      return (
        <SizeEditor
          size={values.size}
          onChange={(size) => {
            onEdit({ size });
          }}
        />
      );
    default: {
      const keys = NAME_LIST_FIELD_KEYS[kind];
      return (
        <NameListField
          label={t(keys.label)}
          names={values.names[kind]}
          placeholder={t(keys.placeholder)}
          onChange={(names) => {
            onEdit({ names: { ...values.names, [kind]: names } });
          }}
        />
      );
    }
  }
}
