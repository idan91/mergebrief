import { TriggerConditionKinds } from "types";

import type { ConditionValues, InstanceConditionKind } from "../types";
import { BotsEditor } from "./BotsEditor";
import { CiEditor } from "./CiEditor";
import { NameListsEditor } from "./NameListsEditor";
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
      return <SizeEditor values={values} onChange={onEdit} />;
    default:
      return (
        <NameListsEditor
          kind={kind}
          lists={values.names[kind]}
          onChange={(lists) => {
            onEdit({ names: { ...values.names, [kind]: lists } });
          }}
        />
      );
  }
}
