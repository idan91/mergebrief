import { useTranslation } from "react-i18next";

import { SwitchRow } from "../SwitchRow";
import {
  useUpdateCheckEditorFacade,
  type UpdateCheckEditorOptions,
} from "./useUpdateCheckEditorFacade";

export type UpdateCheckEditorProps = UpdateCheckEditorOptions;

/** Whether the instance asks for new releases, as a box an Operator ticks. */
export function UpdateCheckEditor(props: UpdateCheckEditorProps) {
  const { t } = useTranslation();
  const row = useUpdateCheckEditorFacade(props);

  return (
    <SwitchRow
      busy={props.saver.busy}
      hint={t("instance.updateCheck.hint")}
      label={t("instance.key.updateCheck")}
      row={row}
    />
  );
}
